(function () {
  "use strict";

  /* ========================================================
     CONFIGURATION
     ======================================================== */

  var AUDIO_PATH = "assets/audio/";

  var LANGUAGES = {
    en: "English",
    ms: "Bahasa Melayu",
    bn: "Melayu Brunei"
  };


  /* ========================================================
     NAVIGATION
     ======================================================== */

  var navToggle = document.getElementById("navToggle");
  var navLinks = document.getElementById("navLinks");
  var navItems = document.querySelectorAll(".nav-link");

  if (navToggle && navLinks) {
    navToggle.addEventListener("click", function () {
      var isOpen = navLinks.classList.toggle("open");

      navToggle.setAttribute("aria-expanded", String(isOpen));
    });
  }

  navItems.forEach(function (link) {
    link.addEventListener("click", function () {
      navLinks.classList.remove("open");

      if (navToggle) {
        navToggle.setAttribute("aria-expanded", "false");
      }
    });
  });


  /* ========================================================
     ACTIVE SECTION NAVIGATION
     ======================================================== */

  var sections = document.querySelectorAll(".page-section");

  if ("IntersectionObserver" in window) {
    var sectionObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;

        var sectionId = entry.target.id;

        navItems.forEach(function (link) {
          link.classList.toggle(
            "active",
            link.getAttribute("href") === "#" + sectionId
          );
        });
      });
    }, {
      rootMargin: "-25% 0px -60% 0px",
      threshold: 0
    });

    sections.forEach(function (section) {
      sectionObserver.observe(section);
    });
  }


  /* ========================================================
     STORY AUDIO PLAYER
     ======================================================== */

  var storyLanguage = document.getElementById("storyLanguage");
  var storyAudio = document.getElementById("storyAudio");
  var storyStatus = document.getElementById("storyAudioStatus");

  function getStoryAudioPath(language) {
    return AUDIO_PATH + "story/story-" + language + ".mp3";
  }

  if (storyLanguage && storyAudio) {
    storyLanguage.addEventListener("change", function () {
      storyAudio.pause();
      storyAudio.removeAttribute("src");
      storyAudio.load();

      storyStatus.textContent =
        LANGUAGES[storyLanguage.value] + " selected. Press play to load the narration.";
    });

    storyAudio.addEventListener("play", function () {
      if (!storyAudio.src) {
        storyAudio.src = getStoryAudioPath(storyLanguage.value);
        storyAudio.load();

        var playPromise = storyAudio.play();

        if (playPromise && typeof playPromise.catch === "function") {
          playPromise.catch(function () {
            storyStatus.textContent =
              "Narration could not be played. Check that the audio file exists.";
          });
        }
      }
    });

    storyAudio.addEventListener("error", function () {
      storyStatus.textContent =
        "Narration file unavailable. Please check the audio file path.";
    });

    storyAudio.addEventListener("playing", function () {
      storyStatus.textContent =
        "Now playing: " + LANGUAGES[storyLanguage.value];
    });

    storyAudio.addEventListener("ended", function () {
      storyStatus.textContent = "Narration finished.";
    });
  }


  /* ========================================================
     SCENE AUDIO PLAYER
     ======================================================== */

  function createSceneAudio(sceneId) {
    var wrapper = document.createElement("div");
    wrapper.className = "scene-audio";

    var label = document.createElement("label");
    label.textContent = "Listen to this page";

    var select = document.createElement("select");
    select.setAttribute("aria-label", "Choose narration language");

    Object.keys(LANGUAGES).forEach(function (code) {
      var option = document.createElement("option");
      option.value = code;
      option.textContent = LANGUAGES[code];
      select.appendChild(option);
    });

    var audio = document.createElement("audio");
    audio.controls = true;
    audio.preload = "none";

    var status = document.createElement("p");
    status.className = "scene-audio-status";
    status.textContent = "Choose a language and press play.";

    function updateAudioSource() {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();

      status.textContent =
        LANGUAGES[select.value] + " selected. Press play to listen.";
    }

    select.addEventListener("change", updateAudioSource);

    audio.addEventListener("play", function () {
      if (!audio.src) {
        var sceneNumber = String(sceneId).padStart(2, "0");

        audio.src =
          AUDIO_PATH +
          "scenes/scene" + sceneNumber +
          "/scene" + sceneNumber +
          "-" + select.value + ".mp3";

        audio.load();

        var playPromise = audio.play();

        if (playPromise && typeof playPromise.catch === "function") {
          playPromise.catch(function () {
            status.textContent =
              "Audio unavailable. Check the file name and location.";
          });
        }
      }
    });

    audio.addEventListener("playing", function () {
      status.textContent =
        "Playing " + LANGUAGES[select.value] + " narration.";
    });

    audio.addEventListener("error", function () {
      status.textContent =
        "Audio file unavailable. Please check the audio folder.";
    });

    audio.addEventListener("ended", function () {
      status.textContent = "Narration finished.";
    });

    wrapper.appendChild(label);
    wrapper.appendChild(select);
    wrapper.appendChild(audio);
    wrapper.appendChild(status);

    return wrapper;
  }


  /* ========================================================
     SCENE GALLERY
     ======================================================== */

  var NR = window.NRScene;
  var grid = document.getElementById("grid");

  if (!grid) return;

  if (!NR || !NR.config || !Array.isArray(NR.config.scenes)) {
    grid.textContent =
      "Unable to load the story scenes. Please check config.js and sceneLoader.js.";
    return;
  }

  NR.config.scenes.forEach(function (scene) {
    var card = document.createElement("article");
    card.className = "scene-card";

    /* Thumbnail */

    var thumb = document.createElement("div");
    thumb.className = "thumb";

    var number = document.createElement("span");
    number.className = "scene-number";
    number.textContent =
      "PAGE " + String(scene.id).padStart(2, "0");

    var img = new Image();
    img.alt = scene.title || ("Scene " + scene.id);
    img.loading = "lazy";

    img.onload = function () {
      thumb.insertBefore(img, number);
    };

    img.onerror = function () {
      thumb.textContent = "Reference image not found";
      thumb.appendChild(number);
    };

    img.src = scene.image;

    thumb.appendChild(number);


    /* Card body */

    var body = document.createElement("div");
    body.className = "body";

    var heading = document.createElement("h3");
    heading.textContent = scene.title || ("Scene " + scene.id);

    var badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = "Checking 3D files…";

    var row = document.createElement("div");
    row.className = "row";

    var viewLink = document.createElement("a");
    viewLink.href = "viewer.html?scene=" + scene.id;
    viewLink.textContent = "Explore in 3D";

    row.appendChild(viewLink);

    body.appendChild(heading);
    body.appendChild(badge);
    body.appendChild(row);

    /* Scene audio */

    body.appendChild(createSceneAudio(scene.id));

    card.appendChild(thumb);
    card.appendChild(body);

    grid.appendChild(card);


    /* Check actual 3D files */

    if (typeof NR.probeScene === "function") {
      NR.probeScene(scene)
        .then(function (results) {
          if (!results || !results.length) {
            badge.className = "badge bad";
            badge.textContent = "No 3D files configured";
            return;
          }

          var available = results.filter(function (item) {
            return item.exists;
          }).length;

          if (available === results.length) {
            badge.className = "badge ok";
            badge.textContent =
              "3D files found (" + available + ")";
          } else {
            badge.className = "badge bad";
            badge.textContent =
              "Missing 3D files (" +
              available + "/" + results.length + ")";
          }
        })
        .catch(function () {
          badge.className = "badge bad";
          badge.textContent = "Unable to check 3D files";
        });
    } else {
      badge.className = "badge bad";
      badge.textContent = "3D checker unavailable";
    }
  });

})();