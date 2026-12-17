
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
  var narration = $("arNarration");
  var narrationLanguage = "en";
  var audioUnlocked = false;
  var activeNarrationKey = null;

  /* ---------------- 5-second idle controls ---------------- */

  var controlsPanel = $("arControls");
  var controlsIdleTimer = null;
  var CONTROLS_IDLE_DELAY = 5000;

  function showControlsAndResetTimer() {
    if (!controlsPanel) return;

    controlsPanel.classList.remove("ar-controls-hidden");

    if (controlsIdleTimer) {
      clearTimeout(controlsIdleTimer);
    }

    controlsIdleTimer = setTimeout(function () {
      controlsPanel.classList.add("ar-controls-hidden");
    }, CONTROLS_IDLE_DELAY);
  }

  // Only actual user actions reset the timer.
  // Avoid global pointermove and mousemove events.
  ["pointerdown", "touchstart", "keydown", "wheel"].forEach(function (eventName) {
    document.addEventListener(eventName, showControlsAndResetTimer, { passive: true });
  });

  // Start the countdown when the AR page loads.
  showControlsAndResetTimer();

  function stopNarration(reset) {
    if (!narration) return;
    narration.pause();

    if (reset) {
      try {
        narration.currentTime = 0;
      } catch (e) {}
    }
  }

  function setNarrationSource(sceneId) {
    var key = sceneId + "-" + narrationLanguage;

    if (!narration || activeNarrationKey === key) return;

    stopNarration(true);
    activeNarrationKey = key;

    narration.src = "assets/audio/scenes/scene" + sceneId + "/scene" +
      sceneId + "-" + narrationLanguage + ".mp3";

    narration.load();
  }

  function playAfterModelAppears(inst) {
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        if (resident === inst && inst.targetVisible && inst.modelReady) {
          playNarrationFor(inst);
        }
      });
    });
  }

  function playNarrationFor(inst) {
    if (!inst || !inst.modelReady || !inst.targetVisible || !audioUnlocked || !narration) return;

    setNarrationSource(inst.cfg.id);
    stopNarration(true);

    narration.play().catch(function (e) {
      console.warn("[AR] Narration playback was blocked or unavailable:", e);
      $("audioEnable").style.display = "inline-flex";
    });
  }

  $("audioEnable").addEventListener("click", function () {
    audioUnlocked = true;
    $("audioEnable").style.display = "none";

    if (resident && resident.modelReady && resident.targetVisible) {
      playNarrationFor(resident);
    }
  });

  $("arNarrationLanguage").addEventListener("change", function (e) {
    narrationLanguage = e.target.value;

    if (resident && resident.modelReady && resident.targetVisible) {
      activeNarrationKey = null;
      setNarrationSource(resident.cfg.id);
      playNarrationFor(resident);
    } else {
      activeNarrationKey = null;
    }
  });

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
      this.interactive = null;
      this.smoothRoot = null;
      this.targetVisible = false;
      this.modelReady = false;
      this.userScale = 1;

      var THREE = AFRAME.THREE;

      this.smoothPosition = new THREE.Vector3();
      this.smoothQuaternion = new THREE.Quaternion();
      this.smoothScale = new THREE.Vector3(1, 1, 1);
      this.targetPosition = new THREE.Vector3();
      this.targetQuaternion = new THREE.Quaternion();
      this.targetScale = new THREE.Vector3(1, 1, 1);
      this.hasSmoothPose = false;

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
      this.targetVisible = true;

      if (this.result && this.modelReady) {
        if (this.smoothRoot) this.smoothRoot.visible = true;
        this.hasSmoothPose = false;
        hideToast();
        playAfterModelAppears(this);
        return;
      }

      this.load();
    },

    onLost: function () {
      this.targetVisible = false;
      this.hasSmoothPose = false;

      if (this.smoothRoot) this.smoothRoot.visible = false;

      if (resident === this) {
        stopNarration(true);
        toast("Target lost — narration stopped", 1800);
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
              Math.min(100, Math.max(0, Math.round(f * 100))) + "%"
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

        res.dispose();
        this.result = null;
        return;
      }

      if (res.assets.some(function (a) {
        return a.status !== "loaded";
      })) {
        console.error(
          "[AR] " + cfg.title + ": scene is incomplete; narration will not start.",
          res.assets
        );

        toast(cfg.title + ": some 3D files failed to load. Check the console.", 8000);

        res.dispose();
        this.result = null;
        return;
      }

      // The model is placed under a smoothed tracking root.
      // This reduces small MindAR pose fluctuations without changing the GLB origin.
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
      var interactive = new THREE.Group();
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
         * Original centering offset removed to preserve the original GLB positioning.
         */
      }

      fit.scale.setScalar(s);

      offset.add(g);
      interactive.add(offset);
      fit.add(interactive);
      placement.add(fit);

      this.placement = placement;
      this.interactive = interactive;
      this.smoothRoot = new THREE.Group();
      this.smoothRoot.visible = this.targetVisible;

      this.el.sceneEl.object3D.add(this.smoothRoot);
      this.smoothRoot.add(placement);

      this.bindModelGestures();

      // Animation controller — starts automatically; no animation panel.
      this.ctrl = NR.createAnimationController(ctx, res);
      this.ctrl.start();

      this.ctrl.warnings.forEach(function (w) {
        console.warn("[AR] " + w);
      });

      this.modelReady = true;

      if (resident === this && this.targetVisible) {
        this.smoothRoot.visible = true;
        hideToast();
        playAfterModelAppears(this);
      }
    },

    bindModelGestures: function () {
      var self = this;
      var canvas = this.el.sceneEl.canvas;

      if (!canvas || canvas.__nrGesturesBound) return;
      canvas.__nrGesturesBound = true;

      var pointers = new Map();
      var lastPinch = 0;
      var lastPoint = null;

      function activeModel() {
        return resident && resident.interactive ? resident : self;
      }

      canvas.style.touchAction = "none";

      canvas.addEventListener("pointerdown", function (e) {
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        lastPoint = { x: e.clientX, y: e.clientY };

        if (pointers.size === 2) {
          var pts = Array.from(pointers.values());
          lastPinch = Math.hypot(
            pts[0].x - pts[1].x,
            pts[0].y - pts[1].y
          );
        }

        if (canvas.setPointerCapture) {
          try {
            canvas.setPointerCapture(e.pointerId);
          } catch (err) {}
        }
      });

      canvas.addEventListener("pointermove", function (e) {
        if (!pointers.has(e.pointerId)) return;

        var model = activeModel();
        var previous = pointers.get(e.pointerId);

        pointers.set(e.pointerId, {
          x: e.clientX,
          y: e.clientY
        });

        if (pointers.size === 1 && lastPoint && model.interactive) {
          var dx = e.clientX - previous.x;
          var dy = e.clientY - previous.y;

          model.interactive.rotation.y += dx * 0.01;

          model.interactive.rotation.x = Math.max(
            -1.35,
            Math.min(1.35, model.interactive.rotation.x + dy * 0.01)
          );
        } else if (pointers.size >= 2 && model.interactive) {
          var pts = Array.from(pointers.values());

          var distance = Math.hypot(
            pts[0].x - pts[1].x,
            pts[0].y - pts[1].y
          );

          if (lastPinch > 0) {
            model.userScale = Math.max(
              0.5,
              Math.min(3, (model.userScale || 1) * distance / lastPinch)
            );

            model.interactive.scale.setScalar(model.userScale);
          }

          lastPinch = distance;
        }

        lastPoint = { x: e.clientX, y: e.clientY };
      });

      function endPointer(e) {
        pointers.delete(e.pointerId);
        lastPoint = null;
        lastPinch = 0;
      }

      canvas.addEventListener("pointerup", endPointer);
      canvas.addEventListener("pointercancel", endPointer);

      canvas.addEventListener("wheel", function (e) {
        var model = activeModel();

        if (!model.interactive) return;

        e.preventDefault();

        model.userScale = Math.max(
          0.5,
          Math.min(3, (model.userScale || 1) * (e.deltaY < 0 ? 1.08 : 0.92))
        );

        model.interactive.scale.setScalar(model.userScale);
      }, { passive: false });
    },

    unload: function () {
      this.cancelled = true;
      this.targetVisible = false;
      this.hasSmoothPose = false;
      this.modelReady = false;

      stopNarration(true);

      if (this.ctrl) {
        this.ctrl.dispose();
        this.ctrl = null;
      }

      if (this.smoothRoot) {
        this.el.sceneEl.object3D.remove(this.smoothRoot);
        this.smoothRoot = null;
      }

      this.placement = null;
      this.interactive = null;

      if (this.result) {
        this.result.dispose();
        this.result = null;
      }

      if (resident === this) {
        resident = null;
      }
    },

    tick: function (time, dt) {
      if (this.ctrl && this.targetVisible) {
        this.ctrl.update(Math.min(dt / 1000, 0.1));
      }

      if (!this.smoothRoot || !this.targetVisible) return;

      var THREE = AFRAME.THREE;
      var anchor = this.el.object3D;

      anchor.updateMatrixWorld(true);

      anchor.matrixWorld.decompose(
        this.targetPosition,
        this.targetQuaternion,
        this.targetScale
      );

      if (!this.hasSmoothPose) {
        this.smoothPosition.copy(this.targetPosition);
        this.smoothQuaternion.copy(this.targetQuaternion);
        this.smoothScale.copy(this.targetScale);
        this.hasSmoothPose = true;
      } else {
        var delta = Math.min(Math.max(dt || 16, 1), 50) / 1000;
        var alpha = 1 - Math.exp(-8 * delta);

        this.smoothPosition.lerp(this.targetPosition, alpha);
        this.smoothQuaternion.slerp(this.targetQuaternion, alpha);
        this.smoothScale.lerp(this.targetScale, alpha);
      }

      this.smoothRoot.position.copy(this.smoothPosition);
      this.smoothRoot.quaternion.copy(this.smoothQuaternion);
      this.smoothRoot.scale.copy(this.smoothScale);
    },

    remove: function () {
      this.unload();
    }
  });

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) {
      stopNarration(false);
    } else if (resident && resident.modelReady && resident.targetVisible) {
      playAfterModelAppears(resident);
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
