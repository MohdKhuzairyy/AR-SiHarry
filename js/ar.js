
/* =====================================================================
   AR scanner — MindAR image tracking + A-Frame.

   Each tracked image (targetIndex) loads the SAME scene assets and config
   the 3D viewer uses (config.js + NRScene).

   Only one scene is kept in memory at a time; the previous one is disposed
   when another is scanned.

   Animations come from the GLB clips via THREE.AnimationMixer (NRScene).

   Positioning adjustment:
   - Preserve the original GLB positioning.
   - Keep target-relative scaling.
   - Do not automatically centre or reposition the scene.
   ===================================================================== */

(function () {
  "use strict";

  var NR = window.NRScene;
  var CFG = NR.config;

  var $ = function (id) {
    return document.getElementById(id);
  };

  var resident = null;
  var ctx = null;

  function showMsg(title, html) {
    $("arMsgTitle").textContent = title;
    $("arMsgBody").innerHTML = html;
    $("arMsg").style.display = "grid";
  }

  var toastTimer = null;

  function toast(text, ms) {
    var t = $("toast");

    t.textContent = text;
    t.style.display = "block";

    clearTimeout(toastTimer);

    if (ms) {
      toastTimer = setTimeout(function () {
        t.style.display = "none";
      }, ms);
    }
  }

  function hideToast() {
    $("toast").style.display = "none";
  }

  /* ---------------- HUD (controls the currently tracked scene) ---------------- */

  function hudShow(inst) {
    var c = inst.ctrl;

    $("hudTitle").textContent = inst.cfg.title;

    var sel = $("hudAnim");
    sel.innerHTML = "";

    if (!c || !c.hasClips) {
      sel.style.display = "none";
      $("hudPlay").style.display = "none";
      $("hudReplay").style.display = "none";
      $("hudSpeed").style.display = "none";
    } else {
      sel.style.display = "";
      $("hudPlay").style.display = "";
      $("hudReplay").style.display = "";
      $("hudSpeed").style.display = "";

      var add = function (v, t) {
        var o = document.createElement("option");
        o.value = v;
        o.textContent = t;
        sel.appendChild(o);
      };

      add(c.DEFAULT, "Default");

      c.list().forEach(function (x) {
        add(x.name, x.name);
      });

      if (c.list().length > 1) {
        add(c.ALL, "All clips");
      }

      sel.value = c.current();
      $("hudSpeed").value = c.speed();

      $("hudPlay").textContent = c.isPaused() ? "Play" : "Pause";
    }

    $("hud").style.display = "flex";
  }

  function hudHide() {
    $("hud").style.display = "none";
  }

  $("hudAnim").addEventListener("change", function (e) {
    if (resident && resident.ctrl) {
      resident.ctrl.play(e.target.value);
      $("hudPlay").textContent = "Pause";
    }
  });

  $("hudPlay").addEventListener("click", function () {
    if (resident && resident.ctrl) {
      resident.ctrl.toggle();

      $("hudPlay").textContent =
        resident.ctrl.isPaused() ? "Play" : "Pause";
    }
  });

  $("hudReplay").addEventListener("click", function () {
    if (resident && resident.ctrl) {
      resident.ctrl.replay();
      $("hudPlay").textContent = "Pause";
    }
  });

  $("hudSpeed").addEventListener("input", function (e) {
    if (resident && resident.ctrl) {
      resident.ctrl.setSpeed(parseFloat(e.target.value));
    }
  });

  /* ---------------- A-Frame component: one per tracked image ---------------- */

  AFRAME.registerComponent("nr-ar-scene", {
    schema: {
      sceneId: {
        type: "int"
      }
    },

    init: function () {
      var self = this;

      this.cfg = NR.getScene(this.data.sceneId);
      this.loading = false;
      this.cancelled = false;
      this.result = null;
      this.ctrl = null;
      this.placement = null;

      this.el.addEventListener("targetFound", function () {
        self.onFound();
      });

      this.el.addEventListener("targetLost", function () {
        self.onLost();
      });
    },

    onFound: function () {
      if (resident && resident !== this) {
        resident.unload();
      }

      resident = this;
      this.cancelled = false;

      if (this.result) {
        if (this.placement) {
          this.placement.visible = true;
        }

        hudShow(this);
        hideToast();

        return;
      }

      this.load();
    },

    onLost: function () {
      if (resident === this) {
        hudHide();
      }
    },

    load: function () {
      if (this.loading) return;

      var self = this;
      var cfg = this.cfg;
      var THREE = AFRAME.THREE;

      if (!THREE.GLTFLoader) {
        toast("This A-Frame build has no GLTFLoader.", 6000);
        return;
      }

      ctx = ctx || {
        THREE: THREE,
        GLTFLoader: THREE.GLTFLoader,
        DRACOLoader: THREE.DRACOLoader,
        KTX2Loader: THREE.KTX2Loader,
        renderer: this.el.sceneEl.renderer
      };

      this.loading = true;

      toast("Loading " + cfg.title + "… 0%");

      NR.loadScene(ctx, cfg, {
        onProgress: function (f) {
          if (!self.cancelled) {
            toast(
              "Loading " + cfg.title + "… " +
              Math.round(f * 100) + "%"
            );
          }
        }
      })
        .then(function (res) {
          self.loading = false;

          if (self.cancelled) {
            res.dispose();
            return;
          }

          self.build(res);
        })
        .catch(function (e) {
          self.loading = false;

          console.error(e);

          toast(
            "Could not load " + cfg.title + ": " + e.message,
            6000
          );
        });
    },

    build: function (res) {
      var THREE = AFRAME.THREE;
      var cfg = this.cfg;

      this.result = res;

      if (res.loadedCount === 0) {
        var missing = res.assets.map(function (a) {
          return a.entry.url;
        }).join(", ") || "(none configured)";

        toast(
          cfg.title +
          ": no 3D files could be loaded (" +
          missing +
          "). Check config.js.",
          8000
        );

        console.warn(
          "[AR] " + cfg.title + " has no loadable GLB.",
          res.assets
        );

        return;
      }

      if (res.assets.some(function (a) {
        return a.status !== "loaded";
      })) {
        console.warn(
          "[AR] " + cfg.title + ": some GLBs failed",
          res.assets
        );
      }

      // placement: anchor -> placement(pos,rot) -> fit(scale) -> offset -> scene group

      var g = res.group;

      var ar = Object.assign(
        {
          position: [0, 0, 0],
          rotation: [90, 0, 0],
          scale: 1,
          fitToTarget: true,
          fitSize: 1
        },
        cfg.arTransform || {}
      );

      var info = NR.fitInfo(THREE, g);

      var placement = new THREE.Group();

      NR.applyTransform(THREE, placement, {
        position: ar.position,
        rotation: ar.rotation
      });

      var fit = new THREE.Group();
      var offset = new THREE.Group();

      var s = ar.scale;

      if (ar.fitToTarget && info) {
        var footprint = Math.max(
          info.size.x,
          info.size.z
        ) || 1;

        s *= ar.fitSize / footprint;

        /*
         * POSITIONING CHANGE:
         *
         * Original code:
         * offset.position.set(
         *   -info.center.x,
         *   -info.min.y,
         *   -info.center.z
         * );
         *
         * Removed to preserve the original GLB positioning
         * used by viewer.js.
         */
      }

      fit.scale.setScalar(s);

      offset.add(g);
      fit.add(offset);
      placement.add(fit);

      this.placement = placement;

      this.el.object3D.add(placement);

      // Animation controller
      this.ctrl = NR.createAnimationController(ctx, res);

      this.ctrl.start();

      this.ctrl.warnings.forEach(function (w) {
        console.warn("[AR] " + w);
      });

      if (resident === this) {
        hudShow(this);
        hideToast();
      }
    },

    unload: function () {
      this.cancelled = true;

      if (this.ctrl) {
        this.ctrl.dispose();
        this.ctrl = null;
      }

      if (this.placement) {
        this.el.object3D.remove(this.placement);
        this.placement = null;
      }

      if (this.result) {
        this.result.dispose();
        this.result = null;
      }

      if (resident === this) {
        resident = null;
      }
    },

    tick: function (time, dt) {
      if (this.ctrl && this.el.object3D.visible) {
        this.ctrl.update(Math.min(dt / 1000, 0.1));
      }
    },

    remove: function () {
      this.unload();
    }
  });

  /* ---------------- start ---------------- */

  function start() {
    var tracked = CFG.scenes.map(function (s) {
      return (
        '<a-entity mindar-image-target="targetIndex: ' +
        s.targetIndex +
        '" nr-ar-scene="sceneId: ' +
        s.id +
        '"></a-entity>'
      );
    }).join("");

    $("arRoot").innerHTML =
      '<a-scene mindar-image="imageTargetSrc: ' +
      CFG.mindTarget +
      '; maxTrack: 1; uiLoading: no; uiScanning: yes; uiError: no;" ' +

      'color-space="sRGB" renderer="colorManagement: true; antialias: false; powerPreference: high-performance" ' +

      'vr-mode-ui="enabled: false" ' +
      'device-orientation-permission-ui="enabled: false" embedded>' +

      '<a-light type="hemisphere" color="#ffffff" groundColor="#667788" intensity="1.1"></a-light>' +

      '<a-light type="directional" color="#ffffff" intensity="1.4" position="1 3 2"></a-light>' +

      '<a-camera position="0 0 0" look-controls="enabled: false"></a-camera>' +

      tracked +

      '</a-scene>';

    var sceneEl = $("arRoot").querySelector("a-scene");

    toast("Starting camera…");

    sceneEl.addEventListener("arReady", function () {
      toast("Point the camera at a storybook page", 4000);
    });

    sceneEl.addEventListener("arError", function () {
      showMsg(
        "Camera or tracking could not start",

        "Allow camera access for this site, make sure it is opened over " +
        "<code>https://</code> (or <code>localhost</code>), " +
        "and that <code>" + CFG.mindTarget +
        "</code> is a valid MindAR file."
      );
    });
  }

  /* ---------------- verify MindAR target file ---------------- */

  NR.probe(CFG.mindTarget).then(function (ok) {
    if (!ok) {
      showMsg(
        "AR target file not found",

        "Missing <code>" + CFG.mindTarget +
        "</code>.<br><br>" +

        "Compile your 12 page images <b>in scene order (Scene 1 first)</b> " +
        "with the " +

        "<a href='https://hiukim.github.io/mind-ar-js-doc/tools/compile' " +
        "target='_blank' rel='noopener'>MindAR image compiler</a>, " +

        "download <code>targets.mind</code> and place it at that path " +
        "(or change <code>mindTarget</code> in config.js). " +

        "Scene N is matched to <code>targetIndex = N − 1</code>."
      );

      return;
    }

    start();
  });

})();
