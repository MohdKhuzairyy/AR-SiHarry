#!/usr/bin/env node
/* Asset inventory + validation for the Nakhoda Ragam 3D storybook.
 *
 *   node tools/validate-assets.mjs [projectRoot] [--strict]
 *
 * Reads config.js, then for every scene checks that each configured GLB really
 * exists and is a valid GLB, and lists its REAL animation clips, textures and
 * compression. Also checks scene images and the MindAR target file.
 * Writes ASSET_INVENTORY.md and asset-inventory.json into the project root.
 * No dependencies; only the GLB header + JSON chunk are read (fast on big files).
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const strict = args.includes("--strict");
const root = path.resolve(args.find((a) => !a.startsWith("--")) || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));

/* ---------- load config.js ---------- */
const sandbox = {};
sandbox.window = sandbox;
vm.runInNewContext(fs.readFileSync(path.join(root, "config.js"), "utf8"), sandbox);
const CFG = sandbox.NR_CONFIG;
if (!CFG || !Array.isArray(CFG.scenes)) { console.error("config.js did not define NR_CONFIG.scenes"); process.exit(2); }

const norm = (role, e) => {
  if (!e) return null;
  const o = typeof e === "string" ? { url: e } : { ...e };
  if (!o.url) return null;
  return { role, name: o.name || path.basename(o.url), url: o.url };
};
const listAssets = (s) => [
  norm("scene", s.sceneModel), norm("environment", s.environmentModel),
  ...(s.characterModels || []).map((e) => norm("character", e)),
  ...(s.objectModels || []).map((e) => norm("object", e))
].filter(Boolean);

const MB = (b) => (b / 1048576).toFixed(1) + " MB";

/* ---------- GLB inspection ---------- */
function inspectGLB(file) {
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size;
    const head = Buffer.alloc(20);
    if (fs.readSync(fd, head, 0, 20, 0) < 20) return { valid: false, size, error: "File too small to be a GLB" };
    if (head.readUInt32LE(0) !== 0x46546c67) return { valid: false, size, error: "Not a binary glTF (missing 'glTF' magic) — is it a .gltf or an HTML page?" };
    const version = head.readUInt32LE(4);
    const jsonLen = head.readUInt32LE(12);
    if (head.readUInt32LE(16) !== 0x4e4f534a) return { valid: false, size, error: "First chunk is not JSON" };
    const buf = Buffer.alloc(jsonLen);
    fs.readSync(fd, buf, 0, jsonLen, 20);
    const j = JSON.parse(buf.toString("utf8"));

    const acc = j.accessors || [];
    const animations = (j.animations || []).map((a, i) => {
      let dur = 0;
      (a.samplers || []).forEach((s) => { const m = acc[s.input] && acc[s.input].max; if (m && m[0] > dur) dur = m[0]; });
      return { name: a.name || `(unnamed #${i + 1})`, duration: +dur.toFixed(3), channels: (a.channels || []).length };
    });
    const mimes = {};
    (j.images || []).forEach((im) => { const m = im.mimeType || (im.uri ? path.extname(im.uri).slice(1) : "unknown"); mimes[m] = (mimes[m] || 0) + 1; });
    const ext = j.extensionsUsed || [];
    return {
      valid: true, size, version,
      nodes: (j.nodes || []).length, meshes: (j.meshes || []).length, materials: (j.materials || []).length,
      textures: (j.textures || []).length, images: (j.images || []).length, imageTypes: mimes,
      skins: (j.skins || []).length, cameras: (j.cameras || []).length,
      lights: ext.includes("KHR_lights_punctual") ? ((j.extensions?.KHR_lights_punctual?.lights) || []).length : 0,
      externalUris: [...(j.images || []), ...(j.buffers || [])].filter((x) => x.uri && !x.uri.startsWith("data:")).map((x) => x.uri),
      animations, extensionsUsed: ext,
      compression: {
        draco: ext.includes("KHR_draco_mesh_compression"),
        meshopt: ext.includes("EXT_meshopt_compression"),
        ktx2: ext.includes("KHR_texture_basisu")
      }
    };
  } catch (e) {
    return { valid: false, size: 0, error: "Could not parse GLB: " + e.message };
  } finally { fs.closeSync(fd); }
}

/* ---------- inventory ---------- */
const inv = { generated: new Date().toISOString(), root, scenes: [], target: null, textureFolders: [] };
let problems = 0;

for (const s of CFG.scenes) {
  const entry = { id: s.id, title: s.title, targetIndex: s.targetIndex, image: { path: s.image, exists: fs.existsSync(path.join(root, s.image)) }, assets: [], notes: [] };
  const assets = listAssets(s);
  if (!assets.length) { entry.notes.push("No GLB configured in config.js"); problems++; }
  for (const a of assets) {
    const abs = path.join(root, a.url);
    const rec = { ...a, exists: fs.existsSync(abs) };
    if (!rec.exists) { problems++; rec.note = "MISSING — place your GLB here or edit config.js"; }
    else {
      Object.assign(rec, inspectGLB(abs));
      if (!rec.valid) { problems++; }
      else {
        if (rec.size > 25 * 1048576) entry.notes.push(`${a.name} is ${MB(rec.size)} — heavy for mobile; consider Draco/Meshopt + KTX2 compression.`);
        if (rec.externalUris.length) entry.notes.push(`${a.name} references external files: ${rec.externalUris.join(", ")} (must be uploaded next to it).`);
        if (!rec.animations.length) entry.notes.push(`${a.name} contains no animation clips.`);
      }
    }
    entry.assets.push(rec);
  }
  if (!entry.image.exists) entry.notes.push(`Scene image missing: ${s.image}`);
  const want = (s.animations && s.animations.initialAnimation) || null;
  if (want) {
    const found = entry.assets.some((a) => (a.animations || []).some((c) => c.name === want));
    if (!found && entry.assets.some((a) => a.valid)) entry.notes.push(`initialAnimation "${want}" not found in any loaded GLB.`);
  }
  inv.scenes.push(entry);
}

const targetAbs = path.join(root, CFG.mindTarget);
inv.target = { path: CFG.mindTarget, exists: fs.existsSync(targetAbs), size: fs.existsSync(targetAbs) ? fs.statSync(targetAbs).size : 0 };
if (!inv.target.exists) problems++;

const texExt = /\.(jpe?g|png|webp|ktx2|basis|hdr|exr)$/i;
const walk = (d) => fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]) : [];
inv.looseTextures = walk(path.join(root, "assets")).filter((f) => texExt.test(f) && !f.includes(path.join("assets", "images")))
  .map((f) => path.relative(root, f));

/* ---------- console + markdown ---------- */
const mark = (b) => (b ? "OK" : "MISSING");
const lines = [];
lines.push("# Asset inventory — Nakhoda Ragam 3D storybook", "", `Generated: ${inv.generated}`, "",
  "Statuses come from inspecting the real files. Nothing is assumed from file names.", "");
lines.push("## MindAR target file", "",
  `- \`${inv.target.path}\`: **${mark(inv.target.exists)}**${inv.target.exists ? ` (${MB(inv.target.size)}) — the number of images inside cannot be read from the file; confirm it was compiled from scene 1…12 in order` : " — compile your 12 page images (scene order) and place it here"}`, "");
lines.push("## Summary", "", "| Scene | Image | 3D files | Clips found | Notes |", "|---|---|---|---|---|");
for (const e of inv.scenes) {
  const ok = e.assets.filter((a) => a.valid).length;
  const clips = [...new Set(e.assets.flatMap((a) => (a.animations || []).map((c) => c.name)))];
  lines.push(`| ${e.title} | ${mark(e.image.exists)} | ${ok}/${e.assets.length} valid | ${clips.length ? clips.join(", ") : "—"} | ${e.notes.length ? e.notes.length + " note(s)" : ""} |`);
}
lines.push("");
for (const e of inv.scenes) {
  lines.push(`## ${e.title}  (targetIndex ${e.targetIndex})`, "");
  lines.push(`- Reference image \`${e.image.path}\`: **${mark(e.image.exists)}**`);
  if (!e.assets.length) lines.push("- No GLB configured.");
  for (const a of e.assets) {
    if (!a.exists) { lines.push(`- ${a.role} \`${a.url}\`: **MISSING** — ${a.note}`); continue; }
    if (!a.valid) { lines.push(`- ${a.role} \`${a.url}\`: **INVALID** — ${a.error}`); continue; }
    const comp = Object.entries(a.compression).filter(([, v]) => v).map(([k]) => k).join(", ") || "none";
    lines.push(`- ${a.role} \`${a.url}\`: **OK** ${MB(a.size)} · ${a.meshes} meshes · ${a.materials} materials · ${a.images} images (${Object.entries(a.imageTypes).map(([k, v]) => `${v}× ${k}`).join(", ") || "none"}) · skins ${a.skins} · lights ${a.lights} · compression: ${comp}`);
    lines.push(a.animations.length
      ? `  - Animation clips: ${a.animations.map((c) => `\`${c.name}\` (${c.duration}s)`).join(", ")}`
      : "  - Animation clips: none");
  }
  e.notes.forEach((n) => lines.push(`- ⚠ ${n}`));
  lines.push("");
}
lines.push("## Loose texture files under assets/ (outside assets/images)", "",
  inv.looseTextures.length ? inv.looseTextures.map((t) => `- \`${t}\``).join("\n") : "_None found._", "");

fs.writeFileSync(path.join(root, "ASSET_INVENTORY.md"), lines.join("\n"));
fs.writeFileSync(path.join(root, "asset-inventory.json"), JSON.stringify(inv, null, 2));

const okScenes = inv.scenes.filter((e) => e.assets.length && e.assets.every((a) => a.valid)).length;
console.log(`Scenes with all configured GLBs valid: ${okScenes}/${inv.scenes.length}`);
console.log(`Scene images present: ${inv.scenes.filter((e) => e.image.exists).length}/${inv.scenes.length}`);
console.log(`MindAR target (${inv.target.path}): ${mark(inv.target.exists)}`);
console.log("Wrote ASSET_INVENTORY.md and asset-inventory.json");
if (strict && problems) process.exit(1);
