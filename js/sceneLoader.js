/* =====================================================================
   NRScene — shared scene loader + animation controller
   Used by viewer.html (ES-module three.js) and ar.html (A-Frame's THREE).
   It never imports three itself: the caller passes a context object

     ctx = { THREE, GLTFLoader, DRACOLoader?, KTX2Loader?, MeshoptDecoder?, renderer? }

   so the same code works in both environments.
   ===================================================================== */
(function (global) {
  "use strict";

  var CFG = global.NR_CONFIG || { scenes: [], libs: {} };
  var ALL = "__all__";
  var DEFAULT = "__default__";

  /* ---------- config helpers ---------- */

  function getScene(id) {
    id = parseInt(id, 10);
    for (var i = 0; i < CFG.scenes.length; i++) if (CFG.scenes[i].id === id) return CFG.scenes[i];
    return null;
  }

  function basename(url) { return String(url).split("/").pop(); }

  function norm(role, entry) {
    if (!entry) return null;
    var o = typeof entry === "string" ? { url: entry } : Object.assign({}, entry);
    if (!o.url) return null;
    o.role = role;
    o.name = o.name || basename(o.url);
    return o;
  }

  /** Flat list of every GLB a scene wants: [{role,name,url,transform}] */
  function listAssets(scene) {
    var list = [], p;
    if ((p = norm("scene", scene.sceneModel))) list.push(p);
    if ((p = norm("environment", scene.environmentModel))) list.push(p);
    (scene.characterModels || []).forEach(function (e) { if ((p = norm("character", e))) list.push(p); });
    (scene.objectModels || []).forEach(function (e) { if ((p = norm("object", e))) list.push(p); });
    return list;
  }

  /** Does the file exist? (a 200 that returns an HTML page counts as missing) */
  function probe(url) {
    return fetch(url, { method: "HEAD", cache: "no-store" })
      .then(function (r) {
        if (!r.ok) return false;
        var ct = (r.headers.get("content-type") || "").toLowerCase();
        return ct.indexOf("text/html") === -1;
      })
      .catch(function () { return false; });
  }

  function probeScene(scene) {
    return Promise.all(listAssets(scene).map(function (a) {
      return probe(a.url).then(function (ok) { return { entry: a, exists: ok }; });
    }));
  }

  /* ---------- three helpers ---------- */

  var DEG = Math.PI / 180;

  function applyTransform(THREE, obj, t) {
    if (!t) return obj;
    if (t.position) obj.position.set(t.position[0] || 0, t.position[1] || 0, t.position[2] || 0);
    if (t.rotation) obj.rotation.set((t.rotation[0] || 0) * DEG, (t.rotation[1] || 0) * DEG, (t.rotation[2] || 0) * DEG);
    if (t.scale != null) {
      if (Array.isArray(t.scale)) obj.scale.set(t.scale[0], t.scale[1], t.scale[2]);
      else obj.scale.setScalar(t.scale);
    }
    return obj;
  }

  /** Bounding info for the whole scene (environment included). null if empty. */
  function fitInfo(THREE, obj) {
    obj.updateWorldMatrix(true, true);
    var box = new THREE.Box3().setFromObject(obj);
    if (box.isEmpty()) return null;
    var size = box.getSize(new THREE.Vector3());
    var center = box.getCenter(new THREE.Vector3());
    return { box: box, min: box.min.clone(), max: box.max.clone(), size: size, center: center, radius: Math.max(size.length() / 2, 0.001) };
  }

  /** Free GPU + bitmap memory of everything under obj. */
  function disposeObject(obj) {
    if (!obj) return;
    obj.traverse(function (o) {
      if (o.geometry && o.geometry.dispose) o.geometry.dispose();
      var mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      mats.forEach(function (m) {
        Object.keys(m).forEach(function (k) {
          var v = m[k];
          if (v && v.isTexture) {
            if (v.image && typeof v.image.close === "function") { try { v.image.close(); } catch (e) {} }
            v.dispose();
          }
        });
        m.dispose();
      });
      if (o.skeleton && o.skeleton.dispose) o.skeleton.dispose();
    });
    if (obj.parent) obj.parent.remove(obj);
  }

  function makeGLTFLoader(ctx) {
    var libs = CFG.libs || {};
    var loader = new ctx.GLTFLoader();
    try {
      if (ctx.DRACOLoader) {
        var d = new ctx.DRACOLoader();
        d.setDecoderPath(libs.dracoPath);
        loader.setDRACOLoader(d);
      }
    } catch (e) { console.warn("[NRScene] Draco unavailable:", e); }
    try {
      if (ctx.KTX2Loader && ctx.renderer) {
        var k = new ctx.KTX2Loader();
        k.setTranscoderPath(libs.basisPath);
        k.detectSupport(ctx.renderer);
        loader.setKTX2Loader(k);
      }
    } catch (e) { console.warn("[NRScene] KTX2 unavailable:", e); }
    if (ctx.MeshoptDecoder && loader.setMeshoptDecoder) loader.setMeshoptDecoder(ctx.MeshoptDecoder);
    return loader;
  }

  /* ---------- scene loading ---------- */

  /**
   * Load every GLB of a scene into one THREE.Group.
   * Missing / broken files never throw: they are reported in result.assets.
   *
   * result = { scene, group, assets:[{entry,status,message,clips}], clips:[{name,clip,root,source}],
   *            warnings:[], loadedCount, dispose() }
   */
  function loadScene(ctx, scene, opts) {
    opts = opts || {};
    var THREE = ctx.THREE;
    var loader = ctx._nrLoader || (ctx._nrLoader = makeGLTFLoader(ctx));
    var assets = listAssets(scene);
    var fracs = assets.map(function () { return 0; });

    var group = new THREE.Group();
    group.name = "nr-scene-" + scene.id;
    applyTransform(THREE, group, scene.modelTransform);

    var result = { scene: scene, group: group, assets: [], clips: [], warnings: [], loadedCount: 0 };
    result.dispose = function () { disposeObject(group); };

    function report(label) {
      if (!opts.onProgress) return;
      var sum = 0; for (var i = 0; i < fracs.length; i++) sum += fracs[i];
      opts.onProgress(fracs.length ? Math.min(1, Math.max(0, sum / fracs.length)) : 1, label);
    }

    if (!assets.length) {
      result.warnings.push("No GLB files are configured for this scene in config.js.");
      report("");
      return Promise.resolve(result);
    }

    function classify(err) {
      var msg = (err && (err.message || err.type)) ? String(err.message || err.type) : String(err);
      if (/404|not found/i.test(msg)) return { status: "missing", message: "File not found (404)." };
      if (/Unexpected token|JSON|not a valid|Invalid typed array/i.test(msg))
        return { status: "missing", message: "Server returned something that is not a GLB (the file is probably missing)." };
      return { status: "error", message: msg };
    }

    return Promise.all(assets.map(function (a, i) {
      return new Promise(function (resolve) {
        loader.load(
          a.url,
          function (gltf) { fracs[i] = 1; report(a.name); resolve({ entry: a, gltf: gltf }); },
          function (ev) { if (ev && ev.lengthComputable && ev.total) { fracs[i] = Math.min(1, Math.max(0, ev.loaded / ev.total)); report(a.name); } },
          function (err) { fracs[i] = 1; report(a.name); resolve({ entry: a, error: err }); }
        );
      });
    })).then(function (items) {
      items.forEach(function (it) {
        if (it.error) {
          var c = classify(it.error);
          result.assets.push({ entry: it.entry, status: c.status, message: c.message, clips: [] });
          return;
        }
        var root = it.gltf.scene;
        root.name = it.entry.name;
        applyTransform(THREE, root, it.entry.transform);
        group.add(root);
        var clipNames = [];
        (it.gltf.animations || []).forEach(function (clip, n) {
          if (!clip.name) clip.name = "Clip " + (n + 1);
          clipNames.push(clip.name);
          result.clips.push({ name: clip.name, clip: clip, root: root, source: it.entry.name });
        });
        result.assets.push({ entry: it.entry, status: "loaded", message: "", clips: clipNames });
        result.loadedCount++;
      });
      return result;
    });
  }

  /* ---------- animation controller ---------- */

  /**
   * Controls the REAL clips found in the loaded GLBs (one AnimationMixer per model).
   * Selecting a clip name plays it on every model that has it; models without
   * that clip keep running their own first clip (so e.g. an environment loop keeps
   * going while the character switches between Idle and Walk).
   */
  function createAnimationController(ctx, result) {
    var THREE = ctx.THREE;
    var cfgA = result.scene.animations || {};
    var crossfade = cfgA.crossfade != null ? cfgA.crossfade : 0.3;

    var mixers = new Map();     // root -> mixer
    var byName = new Map();     // clip name -> [{clip,root,source}]
    var firstOfRoot = new Map();// root -> first clip entry
    var warnings = [];

    result.clips.forEach(function (c) {
      if (!mixers.has(c.root)) mixers.set(c.root, new THREE.AnimationMixer(c.root));
      if (!firstOfRoot.has(c.root)) firstOfRoot.set(c.root, c);
      var arr = byName.get(c.name) || [];
      arr.push(c);
      byName.set(c.name, arr);
    });

    var active = [];
    var fading = [];
    var state = { current: null, paused: false, speed: 1 };

    function list() {
      var out = [];
      byName.forEach(function (arr, name) {
        var dur = 0, src = [];
        arr.forEach(function (c) { dur = Math.max(dur, c.clip.duration || 0); if (src.indexOf(c.source) < 0) src.push(c.source); });
        out.push({ name: name, duration: dur, sources: src });
      });
      return out;
    }


function resolveTargets(name) {
    // Play every animation clip found in all loaded models.
    if (name === ALL || name === DEFAULT) {
        return result.clips.slice();
    }

    // When a specific animation is selected, play that animation
    // on matching models while keeping other models' first clips running.
    var named = (byName.get(name) || []).slice();

    firstOfRoot.forEach(function (first, root) {
        var has = named.some(function (c) {
            return c.root === root;
        });

        if (!has) {
            named.push(first);
        }
    });

    return named;
}


    function play(name, o) {
      o = o || {};
      var fade = o.fade != null ? o.fade : crossfade;
      var targets = resolveTargets(name);
      if (!targets.length) return false;
      var next = targets.map(function (c) { return mixers.get(c.root).clipAction(c.clip); });

      active.forEach(function (a) {
        if (next.indexOf(a) === -1) {
          if (fade > 0) { a.fadeOut(fade); fading.push({ a: a, t: fade }); } else a.stop();
        }
      });
      var hadActive = active.length > 0;
      next.forEach(function (a) {
        var fi = -1;
        for (var i = 0; i < fading.length; i++) if (fading[i].a === a) fi = i;
        if (fi > -1) fading.splice(fi, 1);
        if (active.indexOf(a) === -1) {
          a.reset();
          a.setLoop(THREE.LoopRepeat, Infinity);
          a.enabled = true;
          if (fade > 0 && hadActive) a.fadeIn(fade);
          a.play();
        }
        a.paused = false;
      });
      active = next;
      state.current = name;
      state.paused = false;
      return true;
    }

    function pause() { state.paused = true; active.forEach(function (a) { a.paused = true; }); }
    function resume() { state.paused = false; active.forEach(function (a) { a.paused = false; }); }
    function toggle() { if (state.paused) resume(); else pause(); return !state.paused; }
    function replay() {
      active.forEach(function (a) { a.reset(); a.paused = false; a.play(); });
      state.paused = false;
    }
    function setSpeed(s) {
      state.speed = s;
      mixers.forEach(function (m) { m.timeScale = s; });
    }
    function update(dt) {
      mixers.forEach(function (m) { m.update(dt); });
      if (fading.length) {
        fading = fading.filter(function (f) {
          f.t -= dt;
          if (f.t <= 0) { f.a.stop(); return false; }
          return true;
        });
      }
    }

    /** Pick the starting clip from config; fall back gracefully if it does not exist. */
    function start() {
      if (!result.clips.length) return null;
      var name = DEFAULT;
      var want = cfgA.initialAnimation;
      if (want) {
        if (byName.has(want)) name = want;
        else warnings.push('Configured initialAnimation "' + want + '" was not found in the GLB files; using each model\'s first clip instead.');
      }
      (cfgA.availableClips || []).forEach(function (n) {
        if (!byName.has(n)) warnings.push('config.js lists clip "' + n + '" but no loaded GLB contains it.');
      });
      if (cfgA.speed && cfgA.speed !== 1) setSpeed(cfgA.speed);
      play(name, { fade: 0 });
      if (cfgA.autoplay === false) pause();
      return name;
    }

    function dispose() {
      active = []; fading = [];
      mixers.forEach(function (m) { m.stopAllAction(); m.uncacheRoot(m.getRoot()); });
      mixers.clear();
    }

    return {
      ALL: ALL, DEFAULT: DEFAULT, warnings: warnings,
      hasClips: result.clips.length > 0,
      list: list, play: play, pause: pause, resume: resume, toggle: toggle, replay: replay,
      setSpeed: setSpeed, update: update, start: start, dispose: dispose,
      isPaused: function () { return state.paused; },
      current: function () { return state.current; },
      speed: function () { return state.speed; }
    };
  }

  global.NRScene = {
    ALL: ALL, DEFAULT: DEFAULT, config: CFG,
    getScene: getScene, listAssets: listAssets, probe: probe, probeScene: probeScene,
    loadScene: loadScene, createAnimationController: createAnimationController,
    fitInfo: fitInfo, applyTransform: applyTransform, disposeObject: disposeObject
  };
})(typeof window !== "undefined" ? window : globalThis);
