/* =====================================================================
   Nakhoda Ragam 3D Storybook — CENTRAL ASSET CONFIGURATION
   ---------------------------------------------------------------------
   Used by BOTH viewer.html and ar.html, so a scene always shows the same
   assets in 3D viewer and AR.

   EVERY PATH BELOW IS AN EDITABLE PLACEHOLDER. Nothing is substituted:
   if a file does not exist the viewer says so and shows nothing for it.

   Two asset modes (can even be mixed):
     1. COMBINED  – one GLB with environment + characters + props + clips:
            sceneModel: "assets/models/scene1/scene.glb"
     2. SEPARATE  – set sceneModel to null and list the pieces:
            sceneModel: null,
            environmentModel: "assets/models/scene1/environment.glb",
            characterModels: [
              { name: "Nakhoda Ragam", url: "assets/models/scene1/nakhoda.glb",
                transform: { position: [0,0,0], rotation: [0,0,0], scale: 1 } }
            ],
            objectModels: [ "assets/models/scene1/boat.glb" ]
      Entries may be a plain string or { name, url, transform }.

   Transforms: position in model units, rotation in DEGREES [x,y,z],
   scale = number or [x,y,z].

   modelTransform  – correction applied to the whole scene in viewer AND AR
                     (e.g. rotation [0,180,0] if the model faces backwards).
   arTransform     – extra placement used only by the AR scanner.
                     fitToTarget: true  -> scene is auto-scaled so its widest
                                           footprint equals fitSize x the
                                           tracked image width, base sitting
                                           on the image centre.
                     scale multiplies the auto-fit; rotation [90,0,0] stands a
                     Y-up model upright on an image lying flat. Use [0,0,0]
                     if the printed image is hung on a wall and you want the
                     model to lie flat against it.
   animations      – autoplay, initialAnimation (exact clip name from the GLB,
                     or null for "first clip of each model"), crossfade
                     seconds, default speed. availableClips is informational
                     only: the UI always reads the REAL clip names from the
                     GLB files at runtime (run tools/validate-assets.mjs to
                     list them).
   targetIndex     – index of this scene's image inside targets.mind. The
                     images must be compiled in scene order 1..12.
   ===================================================================== */
(function (global) {
  "use strict";

  function makeScene(id, overrides) {
    var n = (id < 10 ? "0" : "") + id;
    var base = {
      id: id,
      title: "Scene " + n,
      image: "assets/images/scene" + id + ".jpg",

      // --- MODE 1: combined GLB (placeholder path) ---
      sceneModel: "assets/models/scene" + id + "/scene.glb",

      // --- MODE 2: separate GLBs (leave empty / null when using mode 1) ---
      environmentModel: null,
      characterModels: [],
      objectModels: [],

      targetIndex: id - 1,

      modelTransform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: 1 },
      arTransform: {
        position: [0, 0, 0],
        rotation: [90, 0, 0],
        scale: 1,
        fitToTarget: true,
        fitSize: 1
      },

      animations: {
        autoplay: true,
        initialAnimation: null,
        availableClips: [],
        crossfade: 0.3,
        speed: 1
      }
    };
    for (var k in overrides) {
      if (Object.prototype.hasOwnProperty.call(overrides, k)) base[k] = overrides[k];
    }
    return base;
  }

  global.NR_CONFIG = {
    storyTitle: "Nakhoda Ragam — 3D Interactive Storybook",

    // Single MindAR file containing all 12 target images, compiled in scene order.
    mindTarget: "assets/targets/targets.mind",

    // Decoder locations (Draco / KTX2 / Basis) for compressed GLBs.
    libs: {
      dracoPath: "https://www.gstatic.com/draco/versioned/decoders/1.5.6/",
      basisPath: "https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/libs/basis/"
    },

    // Each scene is fully independent: edit any entry without affecting others.
    scenes: [
      makeScene(1,  { title: "Scene 01" }),
      makeScene(2,  { title: "Scene 02" }),
      makeScene(3,  { title: "Scene 03" }),
      makeScene(4,  { title: "Scene 04" }),
      makeScene(5,  { title: "Scene 05" }),
      makeScene(6,  { title: "Scene 06" }),
      makeScene(7,  { title: "Scene 07" }),
      makeScene(8,  { title: "Scene 08" }),
      makeScene(9,  { title: "Scene 09" }),
      makeScene(10, { title: "Scene 10" }),
      makeScene(11, { title: "Scene 11" }),
      makeScene(12, { title: "Scene 12" })
    ]
  };
})(typeof window !== "undefined" ? window : globalThis);
