
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const NR = window.NRScene;
const CFG = NR.config;
const $ = (id) => document.getElementById(id);

const isMobile =
  /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
  matchMedia("(pointer:coarse)").matches;

let renderer, camera, controls, scene3d, ctx;
let current = null;
let home = null;
let token = 0;

const clock = new THREE.Clock();

/* =========================================
   STORY NARRATION
========================================= */

const storyAudio = document.getElementById("storyAudio");

let narrationLanguage = "en";
let narrationScene = null;

const narrationLanguages = {
  en: "English",
  ms: "Bahasa Melayu",
  bn: "Melayu Brunei"
};

function getLanguageName(language) {
  return narrationLanguages[language] || "English";
}

let narrationAudioUnlocked = false;

function showNarrationAudioGate() {
  const gate = $("audioGate");
  if (gate && !narrationAudioUnlocked) gate.style.display = "flex";
}

function hideNarrationAudioGate() {
  const gate = $("audioGate");
  if (gate) gate.style.display = "none";
}

async function requestNarrationAutoplay() {
  if (!storyAudio || !narrationScene) return;

  try {
    await storyAudio.play();
    narrationAudioUnlocked = true;
    hideNarrationAudioGate();
  } catch (error) {
    if (error && (error.name === "NotAllowedError" || error.name === "AbortError")) {
      showNarrationAudioGate();
      $("narrationStatus").textContent =
        "Tap Enable Audio once to allow automatic story narration.";
    } else {
      console.error("Narration autoplay error:", error);
      $("narrationStatus").textContent =
        "Narration file could not be played. Check the audio file path.";
    }
  }
}

function updateNarrationSource(sceneId) {

  narrationScene = sceneId;

  if (!storyAudio) return;

  storyAudio.pause();
  storyAudio.currentTime = 0;

  const audioPath =
    `assets/audio/scenes/scene${sceneId}/scene${sceneId}-${narrationLanguage}.mp3`;

  storyAudio.src = audioPath;
  storyAudio.load();

  $("btnNarrationPlay").textContent = "▶ Play Narration";

  $("narrationStatus").textContent =
    `Scene ${sceneId} · ${getLanguageName(narrationLanguage)}`;

  requestNarrationAutoplay();
}

async function playNarration() {

  if (!narrationScene || !storyAudio) return;

  if (storyAudio.paused) {

    try {
      await storyAudio.play();
    } catch (error) {
      console.error("Narration playback error:", error);

      $("narrationStatus").textContent =
        "Unable to play narration. Please check the audio file.";
    }

  } else {

    storyAudio.pause();

  }
}

function replayNarration() {

  if (!narrationScene || !storyAudio) return;

  storyAudio.currentTime = 0;

  storyAudio.play().catch(error => {
    console.error("Narration replay error:", error);

    $("narrationStatus").textContent =
      "Unable to replay narration. Please check the audio file.";
  });
}

function wireNarration() {

  if (!storyAudio) {
    console.warn("Story audio element was not found.");
    return;
  }

  $("narrationLanguage").addEventListener("change", (e) => {

    narrationLanguage = e.target.value;
    updateNarrationSource(narrationScene);

  });

  const audioGateButton = $("audioGateButton");
  if (audioGateButton) {
    audioGateButton.addEventListener("click", async () => {
      try {
        await storyAudio.play();
        narrationAudioUnlocked = true;
        hideNarrationAudioGate();
      } catch (error) {
        console.error("Audio enable error:", error);
        $("narrationStatus").textContent =
          "Audio could not start. Check the narration file and try again.";
      }
    });
  }

  $("btnNarrationPlay").addEventListener("click", playNarration);

  $("btnNarrationReplay").addEventListener("click", replayNarration);

  storyAudio.addEventListener("play", () => {
    $("btnNarrationPlay").textContent = "Ⅱ Pause Narration";
    $("narrationStatus").textContent = "Narration is playing...";
  });

  storyAudio.addEventListener("pause", () => {

    $("btnNarrationPlay").textContent = "▶ Play Narration";

    if (storyAudio.currentTime > 0 && !storyAudio.ended) {
      $("narrationStatus").textContent = "Narration paused.";
    }

  });

  storyAudio.addEventListener("ended", () => {

    $("btnNarrationPlay").textContent = "▶ Play Narration";

    $("narrationStatus").textContent =
      "Narration completed.";

  });

  storyAudio.addEventListener("error", () => {

    $("btnNarrationPlay").textContent = "▶ Play Narration";

    $("narrationStatus").textContent =
      "Audio unavailable. Please check the narration file.";

  });

}

/* =========================================
   HELPERS
========================================= */

function fatal(msg) {

  $("fatalMsg").textContent = msg;
  $("fatal").style.display = "grid";
  $("loading").style.display = "none";

}

function notice(text, kind) {

  const d = document.createElement("div");

  d.className = "msg" + (kind === "bad" ? " bad" : "");
  d.textContent = text;

  $("notice").appendChild(d);

}

const clearNotices = () => ($("notice").innerHTML = "");

function esc(s) {

  return String(s).replace(/[&<>"]/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;"
  }[c]));

}

/* =========================================
   RENDERER
========================================= */

function init() {

  try {

    renderer = new THREE.WebGLRenderer({
      antialias: !isMobile,
      powerPreference: "high-performance"
    });

  } catch (e) {

    fatal(
      "WebGL is not available on this device or browser. Try another browser or enable hardware acceleration."
    );

    return false;

  }

  renderer.setPixelRatio(
    Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2)
  );

  $("stage").appendChild(renderer.domElement);

  renderer.domElement.addEventListener("webglcontextlost", (e) => {

    e.preventDefault();

    fatal(
      "The graphics context was lost (usually memory pressure on mobile). Reload to continue."
    );

  });

  scene3d = new THREE.Scene();

  scene3d.background = new THREE.Color(0x10121c);

  scene3d.add(
    new THREE.HemisphereLight(0xffffff, 0x445566, 1.1)
  );

  const sun = new THREE.DirectionalLight(0xffffff, 1.6);

  sun.position.set(5, 10, 7);

  scene3d.add(sun);

  camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1000);

  controls = new OrbitControls(camera, renderer.domElement);

  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.screenSpacePanning = true;

  ctx = {
    THREE,
    GLTFLoader,
    DRACOLoader,
    KTX2Loader,
    MeshoptDecoder,
    renderer
  };

  const ro = new ResizeObserver(resize);

  ro.observe($("stage"));

  resize();

  renderer.setAnimationLoop(() => {

    const dt = Math.min(clock.getDelta(), 0.1);

    if (current && current.controller) {
      current.controller.update(dt);
    }

    controls.update();

    renderer.render(scene3d, camera);

  });

  return true;

}

function resize() {

  const w = $("stage").clientWidth || window.innerWidth;
  const h = $("stage").clientHeight || window.innerHeight;

  renderer.setSize(w, h, false);

  camera.aspect = w / h;

  camera.updateProjectionMatrix();

}

/* =========================================
   CAMERA
========================================= */

function fitCamera(info) {

  if (!info) {

    camera.position.set(3, 2, 5);

    controls.target.set(0, 0, 0);

    camera.near = 0.1;
    camera.far = 1000;

    controls.minDistance = 0.2;
    controls.maxDistance = 100;

  } else {

    const r = info.radius;

    const dist =
      (r / Math.sin((camera.fov * Math.PI) / 360)) * 0.98;

    const dir = new THREE.Vector3(0.6, 0.45, 1).normalize();

    camera.position.copy(info.center).addScaledVector(dir, dist);

    controls.target.copy(info.center);

    camera.near = Math.max(r / 500, 0.001);
    camera.far = r * 200;

    controls.minDistance = r * 0.05;
    controls.maxDistance = r * 15;

  }

  camera.updateProjectionMatrix();

  controls.update();

  home = {
    pos: camera.position.clone(),
    target: controls.target.clone()
  };

}

function zoom(factor) {

  const off = camera.position.clone().sub(controls.target);

  let len = off.length() * factor;

  len = Math.min(
    Math.max(len, controls.minDistance),
    controls.maxDistance
  );

  camera.position.copy(
    controls.target
  ).add(
    off.setLength(len)
  );

}

/* =========================================
   SCENE LIFECYCLE
========================================= */

function unloadCurrent() {

  if (!current) return;

  if (current.controller) {
    current.controller.dispose();
  }

  scene3d.remove(current.result.group);

  current.result.dispose();

  renderer.renderLists.dispose();

  current = null;

}

function setLoading(show, frac, label) {

  $("loading").style.display = show ? "grid" : "none";

  if (frac != null) {

    const p = Math.round(frac * 100);

    $("loadBar").style.width = p + "%";

    $("loadText").textContent =
      p + "%" + (label ? " — " + label : "");

  }

}

/* =========================================
   ASSET INFORMATION
========================================= */

function renderAssetList(result) {

  const ul = $("assetList");

  ul.innerHTML = "";

  if (!result.assets.length) {

    ul.innerHTML =
      '<li class="warn">No GLB files configured for this scene (edit config.js).</li>';

  }

  result.assets.forEach((a) => {

    const li = document.createElement("li");

    let html =
      `<span class="tag ${a.status}">${a.status}</span>` +
      `<b>${esc(a.entry.role)}</b> — ${esc(a.entry.url)}`;

    if (a.status === "loaded") {

      html += `<div class="muted">${
        a.clips.length
          ? "Clips: " + esc(a.clips.join(", "))
          : "No animation clips in this file."
      }</div>`;

    } else {

      html += `<div class="warn">${esc(a.message)} Put your GLB at this path or change it in config.js.</div>`;

    }

    li.innerHTML = html;

    ul.appendChild(li);

  });

  result.warnings.forEach((w) => {

    const li = document.createElement("li");

    li.className = "warn";
    li.textContent = w;

    ul.appendChild(li);

  });

  $("assetPanel").open =
    result.assets.some((a) => a.status !== "loaded") ||
    result.warnings.length > 0;

}

/* =========================================
   ANIMATION UI
========================================= */

function buildAnimUI(controller) {

  const sel = $("animSelect");

  sel.innerHTML = "";

  if (!controller || !controller.hasClips) {

    $("animControls").style.display = "none";

    $("animEmpty").style.display = "block";

    $("animEmpty").textContent =
      "No animation clips were found in this scene's GLB file(s).";

    return;

  }

  $("animControls").style.display = "block";

  $("animEmpty").style.display = "none";

  const clips = controller.list();

  const add = (value, text) => {

    const o = document.createElement("option");

    o.value = value;
    o.textContent = text;

    sel.appendChild(o);

  };

  add(
    controller.DEFAULT,
    "Scene default (first clip of each model)"
  );

  clips.forEach((c) => {

    add(
      c.name,
      `${c.name} (${c.duration.toFixed(1)}s)`
    );

  });

  if (clips.length > 1) {

    add(
      controller.ALL,
      "All clips together (may blend)"
    );

  }

  const start = controller.start();

  if (start) sel.value = start;

  const speed = controller.speed();

  $("speed").value = speed;

  $("speedVal").textContent = speed.toFixed(2) + "×";

  syncPlayButton();

  updateAnimInfo();

}

function updateAnimInfo() {

  if (!current || !current.controller) return;

  const name = current.controller.current();

  const c = current.controller.list().find(
    (x) => x.name === name
  );

  $("animInfo").textContent =
    c ? "Plays on: " + c.sources.join(", ") : "";

}

function syncPlayButton() {

  $("btnPlay").textContent =
    current &&
    current.controller &&
    current.controller.isPaused()
      ? "Play"
      : "Pause";

}

/* =========================================
   OPEN STORY SCENE
========================================= */

async function openScene(id) {

  const my = ++token;

  const cfg = NR.getScene(id);

  clearNotices();

  if (!cfg) {

    notice(
      `Scene "${id}" does not exist (valid: 1–${CFG.scenes.length}). Showing scene 1.`,
      "bad"
    );

    return openScene(1);

  }

  // Stop previous narration and load the selected scene's audio.
  updateNarrationSource(cfg.id);

  unloadCurrent();

  $("sceneTitle").textContent = cfg.title;

  document.title = cfg.title + " — Nakhoda Ragam 3D";

  $("sceneSelect").value = String(cfg.id);

  $("btnPrev").disabled = cfg.id <= 1;

  $("btnNext").disabled = cfg.id >= CFG.scenes.length;

  history.replaceState(null, "", "?scene=" + cfg.id);

  $("loadTitle").textContent = "Loading " + cfg.title + "…";

  setLoading(true, 0, "");

  let result;

  try {

    result = await NR.loadScene(ctx, cfg, {

      onProgress: (f, label) => {

        if (my === token) {
          setLoading(true, f, label);
        }

      }

    });

  } catch (e) {

    console.error(e);

    if (my === token) {

      setLoading(false);

      notice(
        "Could not load this scene: " + e.message,
        "bad"
      );

    }

    return;

  }

  if (my !== token) {

    result.dispose();

    return;

  }

  scene3d.add(result.group);

  const controller =
    NR.createAnimationController(ctx, result);

    /* ANIMATION DIAGNOSTICS */

    console.group("NAKHODA RAGAM — ANIMATION DIAGNOSTICS");

    console.log("Scene:", cfg.title);

    console.log("Loaded GLB assets:", result.loadedCount);

    console.log("Total animation clip instances:", result.clips.length);

    console.table(
        result.clips.map((clip, index) => ({
            index: index + 1,
            name: clip.name,
            source: clip.source,
            duration: clip.clip.duration,
            root: clip.root.name
        }))
    );

    console.log("Unique animation names:");

    console.table(
        controller.list().map((clip, index) => ({
            index: index + 1,
            name: clip.name,
            duration: clip.duration,
            sources: clip.sources.join(", ")
        }))
    );

    console.groupEnd();
  
current = {
    cfg,
    result,
    controller
  };

  fitCamera(
    NR.fitInfo(THREE, result.group)
  );

  renderAssetList(result);

  buildAnimUI(controller);

  controller.warnings.forEach((w) => notice(w));

  if (result.loadedCount === 0) {

    notice(
      "None of this scene's 3D files could be loaded, so nothing is shown. No substitute model is used — add your GLB(s) at the paths listed under “Scene assets” or edit config.js.",
      "bad"
    );

  } else if (
    result.assets.some((a) => a.status !== "loaded")
  ) {

    notice(
      "Some files for this scene are missing or invalid — see “Scene assets”. The rest is shown."
    );

  }

  setLoading(false);

}

/* =========================================
   UI WIRING
========================================= */

function wireUI() {

  CFG.scenes.forEach((s) => {

    const o = document.createElement("option");

    o.value = String(s.id);

    o.textContent = s.title;

    $("sceneSelect").appendChild(o);

  });

  // Scene selection
  $("sceneSelect").addEventListener("change", (e) => {

    openScene(
      parseInt(e.target.value, 10)
    );

  });

  // Previous scene
  $("btnPrev").addEventListener("click", () => {

    if (current) {
      openScene(current.cfg.id - 1);
    }

  });

  // Next scene
  $("btnNext").addEventListener("click", () => {

    if (current) {
      openScene(current.cfg.id + 1);
    }

  });

  // Camera zoom
  $("btnZoomIn").addEventListener("click", () => zoom(0.8));

  $("btnZoomOut").addEventListener("click", () => zoom(1.25));

  // Camera reset
  $("btnReset").addEventListener("click", () => {

    if (!home) return;

    camera.position.copy(home.pos);

    controls.target.copy(home.target);

    controls.update();

  });

  // Animation selection
  $("animSelect").addEventListener("change", (e) => {

    if (!current || !current.controller) return;

    current.controller.play(e.target.value);

    syncPlayButton();

    updateAnimInfo();

  });

  // Animation play / pause
  $("btnPlay").addEventListener("click", () => {

    if (!current || !current.controller) return;

    current.controller.toggle();

    syncPlayButton();

  });

  // Animation replay
  $("btnReplay").addEventListener("click", () => {

    if (!current || !current.controller) return;

    current.controller.replay();

    syncPlayButton();

  });

  // Animation speed
  $("speed").addEventListener("input", (e) => {

    const v = parseFloat(e.target.value);

    $("speedVal").textContent =
      v.toFixed(2) + "×";

    if (current && current.controller) {
      current.controller.setSpeed(v);
    }

  });

  // Keyboard navigation
  window.addEventListener("keydown", (e) => {

    if (e.target.tagName === "SELECT") return;

    if (e.key === "ArrowRight") {
      $("btnNext").click();
    }

    if (e.key === "ArrowLeft") {
      $("btnPrev").click();
    }

  });

}

/* =========================================
   START APPLICATION
========================================= */

if (init()) {

  wireUI();

  wireNarration();

  const q = parseInt(
    new URLSearchParams(location.search).get("scene"),
    10
  );

  openScene(
    Number.isFinite(q) ? q : 1
  );

}
