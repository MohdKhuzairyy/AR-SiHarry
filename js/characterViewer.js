
/* ============================================================
   NAKHODA RAGAM — CHARACTER 3D VIEWER
   Three.js 0.160.0
   GLTFLoader + OrbitControls
   ============================================================ */

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

/* ============================================================
   CHARACTER CONFIGURATION
   ============================================================ */

const CHARACTERS = {
  nakhoda: {
    name: "Nakhoda Ragam",
    description: "Explore Nakhoda Ragam in an interactive 3D view.",
    model: "assets/models/characters/nakhoda-ragam.glb"
  },

  puteri: {
    name: "Puteri Milau",
    description: "Explore Puteri Milau in an interactive 3D view.",
    model: "assets/models/characters/puteri-milau.glb"
  },

  dayang: {
    name: "Dayang",
    description: "Explore Dayang in an interactive 3D view.",
    model: "assets/models/characters/dayang.glb"
  },

  awang: {
    name: "Awang Satria",
    description: "Explore Awang Satria in an interactive 3D view.",
    model: "assets/models/characters/awang-satria.glb"
  }
};

/* ============================================================
   HTML ELEMENTS
   ============================================================ */

const modal = document.getElementById("characterModal");
const modalBackdrop = document.getElementById("characterModalBackdrop");
const modalClose = document.getElementById("characterModalClose");

const viewerArea = document.getElementById("characterViewerArea");
const viewerMessage = document.getElementById("characterViewerMessage");

const modalName = document.getElementById("modalCharacterName");
const modalDescription = document.getElementById("modalCharacterDescription");

/* ============================================================
   VIEWER VARIABLES
   ============================================================ */

let renderer = null;
let scene = null;
let camera = null;
let controls = null;
let currentModel = null;
let animationFrame = null;
let resizeObserver = null;
let currentLoadToken = 0;

/* ============================================================
   MESSAGE DISPLAY
   ============================================================ */

function showMessage(message) {
  if (!viewerMessage) return;

  viewerMessage.textContent = message;
  viewerMessage.style.display = "grid";
}

/* ============================================================
   OPEN CHARACTER VIEWER
   ============================================================ */

function openCharacter(characterId) {
  const character = CHARACTERS[characterId];

  if (!character) {
    console.error("Unknown character:", characterId);
    return;
  }

  if (!modal || !viewerArea || !viewerMessage) {
    console.error("Character viewer HTML elements are missing.");
    return;
  }

  // Open modal
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";

  if (modalName) {
    modalName.textContent = character.name;
  }

  if (modalDescription) {
    modalDescription.textContent = character.description;
  }

  clearViewer();

  showMessage("Preparing 3D viewer...");

  // Wait until the modal is visible before creating the renderer.
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (!modal.classList.contains("open")) return;

      initialiseViewer(character.model);
    });
  });
}

/* ============================================================
   INITIALISE THREE.JS VIEWER
   ============================================================ */

function initialiseViewer(modelPath) {
  try {
    if (!viewerArea) return;

    // Ensure the viewer has dimensions.
    if (viewerArea.clientHeight < 100) {
      viewerArea.style.minHeight = "420px";
    }

    const width = viewerArea.clientWidth;
    const height = viewerArea.clientHeight;

    if (!width || !height) {
      showMessage("Unable to determine viewer size. Please refresh.");
      console.error("Viewer dimensions:", width, height);
      return;
    }

    showMessage("Loading 3D character...");

    /* SCENE */

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x062b4f);

    /* CAMERA */

    camera = new THREE.PerspectiveCamera(
      40,
      width / height,
      0.01,
      1000
    );

    camera.position.set(0, 1.5, 5);

    /* RENDERER */

    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false
    });

    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, 2)
    );

    renderer.setSize(width, height);

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;

    viewerArea.appendChild(renderer.domElement);

    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";

    /* LIGHTING */

    const hemisphereLight = new THREE.HemisphereLight(
      0xffffff,
      0x38536d,
      2.2
    );

    scene.add(hemisphereLight);

    const mainLight = new THREE.DirectionalLight(
      0xffffff,
      3
    );

    mainLight.position.set(4, 7, 5);
    scene.add(mainLight);

    const fillLight = new THREE.DirectionalLight(
      0x75cfff,
      1.5
    );

    fillLight.position.set(-5, 3, -4);
    scene.add(fillLight);

    const backLight = new THREE.DirectionalLight(
      0xffffff,
      1.2
    );

    backLight.position.set(0, 5, -5);
    scene.add(backLight);

    /* FLOOR */

    const floorGeometry = new THREE.CircleGeometry(3, 64);

    const floorMaterial = new THREE.MeshStandardMaterial({
      color: 0x0c4567,
      roughness: 0.85,
      metalness: 0.05
    });

    const floor = new THREE.Mesh(
      floorGeometry,
      floorMaterial
    );

    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.02;

    scene.add(floor);

    /* ORBIT CONTROLS */

    controls = new OrbitControls(
      camera,
      renderer.domElement
    );

    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 1;
    controls.maxDistance = 12;
    controls.maxPolarAngle = Math.PI / 2 + 0.15;

    controls.target.set(0, 1, 0);

    /* LOAD CHARACTER GLB */

    const loader = new GLTFLoader();
    const loadToken = ++currentLoadToken;

    console.log("Loading character model:", modelPath);

    loader.load(
      modelPath,

      function (gltf) {
        // Ignore models that finish loading after the viewer closes.
        if (
          loadToken !== currentLoadToken ||
          !renderer ||
          !scene
        ) {
          disposeObject(gltf.scene);
          return;
        }

        currentModel = gltf.scene;

        /* ENABLE MODEL MATERIALS */

        currentModel.traverse((child) => {
          if (child.isMesh) {
            child.castShadow = true;
            child.receiveShadow = true;

            if (child.material) {
              const materials = Array.isArray(child.material)
                ? child.material
                : [child.material];

              materials.forEach((material) => {
                material.needsUpdate = true;
              });
            }
          }
        });

        /* CALCULATE ORIGINAL MODEL DIMENSIONS */

        const originalBox = new THREE.Box3().setFromObject(
          currentModel
        );

        const originalSize = new THREE.Vector3();
        const originalCenter = new THREE.Vector3();

        originalBox.getSize(originalSize);
        originalBox.getCenter(originalCenter);

        const maxDimension = Math.max(
          originalSize.x,
          originalSize.y,
          originalSize.z
        );

        if (!Number.isFinite(maxDimension) || maxDimension <= 0) {
          showMessage("The loaded model has invalid dimensions.");
          console.error("Invalid model dimensions:", originalSize);
          return;
        }

        /* CENTRE AND NORMALISE MODEL */

        currentModel.position.x -= originalCenter.x;
        currentModel.position.y -= originalBox.min.y;
        currentModel.position.z -= originalCenter.z;

        const targetSize = 2.5;
        const scale = targetSize / maxDimension;

        currentModel.scale.multiplyScalar(scale);

        scene.add(currentModel);

        /* RECALCULATE MODEL DIMENSIONS */

        const finalBox = new THREE.Box3().setFromObject(
          currentModel
        );

        const finalSize = new THREE.Vector3();
        const finalCenter = new THREE.Vector3();

        finalBox.getSize(finalSize);
        finalBox.getCenter(finalCenter);

        /* POSITION CAMERA */

        const sphere = new THREE.Sphere();
        finalBox.getBoundingSphere(sphere);

        const radius = Math.max(sphere.radius, 0.5);

        const distance =
          radius / Math.sin(THREE.MathUtils.degToRad(40 / 2));

        camera.position.set(
          0,
          finalCenter.y + radius * 0.25,
          distance * 1.15
        );

        camera.near = Math.max(0.01, radius / 100);
        camera.far = Math.max(100, distance * 10);
        camera.updateProjectionMatrix();

        controls.target.copy(finalCenter);
        controls.update();

        viewerMessage.style.display = "none";

        console.log("Character loaded successfully:", modelPath);
        console.log("Model dimensions:", finalSize);
        console.log("Animation clips:", gltf.animations);

      },

      function (progress) {
        if (loadToken !== currentLoadToken) return;

        if (progress.total > 0) {
          const percentage = Math.round(
            (progress.loaded / progress.total) * 100
          );

          showMessage(
            "Loading 3D character... " + percentage + "%"
          );
        } else {
          showMessage("Loading 3D character...");
        }
      },

      function (error) {
        if (loadToken !== currentLoadToken) return;

        console.error("Character model loading error:", error);
        console.error("Failed model path:", modelPath);

        showMessage(
          "Unable to load this character. Check the browser console and GLB file path."
        );
      }
    );

    /* ANIMATION LOOP */

    function animate() {
      if (!renderer || !scene || !camera) return;

      animationFrame = requestAnimationFrame(animate);

      if (controls) {
        controls.update();
      }

      renderer.render(scene, camera);
    }

    animate();

    /* RESIZE OBSERVER */

    resizeObserver = new ResizeObserver(() => {
      if (!renderer || !camera || !viewerArea) return;

      const newWidth = viewerArea.clientWidth;
      const newHeight = viewerArea.clientHeight;

      if (!newWidth || !newHeight) return;

      camera.aspect = newWidth / newHeight;
      camera.updateProjectionMatrix();

      renderer.setSize(newWidth, newHeight);
    });

    resizeObserver.observe(viewerArea);

  } catch (error) {
    console.error("3D viewer initialisation error:", error);

    showMessage(
      "Unable to initialise the 3D viewer. Check WebGL support and the browser console."
    );
  }
}

/* ============================================================
   DISPOSE MODEL RESOURCES
   ============================================================ */

function disposeObject(object) {
  if (!object) return;

  object.traverse((child) => {
    if (child.geometry) {
      child.geometry.dispose();
    }

    if (child.material) {
      const materials = Array.isArray(child.material)
        ? child.material
        : [child.material];

      materials.forEach((material) => {
        Object.keys(material).forEach((key) => {
          const value = material[key];

          if (value && value.isTexture) {
            value.dispose();
          }
        });

        material.dispose();
      });
    }
  });
}

/* ============================================================
   CLEAR VIEWER
   ============================================================ */

function clearViewer() {
  // Invalidate any model that is still loading.
  currentLoadToken++;

  if (animationFrame !== null) {
    cancelAnimationFrame(animationFrame);
    animationFrame = null;
  }

  if (resizeObserver) {
    resizeObserver.disconnect();
    resizeObserver = null;
  }

  if (controls) {
    controls.dispose();
    controls = null;
  }

  if (scene) {
    if (currentModel) {
      scene.remove(currentModel);
      disposeObject(currentModel);
      currentModel = null;
    }

    scene.traverse((object) => {
      if (object.geometry) {
        object.geometry.dispose();
      }

      if (object.material) {
        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material];

        materials.forEach((material) => {
          material.dispose();
        });
      }
    });

    scene = null;
  }

  if (renderer) {
    renderer.dispose();

    if (renderer.domElement.parentNode) {
      renderer.domElement.parentNode.removeChild(
        renderer.domElement
      );
    }

    renderer = null;
  }

  camera = null;
}

/* ============================================================
   CLOSE CHARACTER VIEWER
   ============================================================ */

function closeCharacterViewer() {
  if (!modal) return;

  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");

  document.body.style.overflow = "";

  clearViewer();

  if (viewerMessage) {
    viewerMessage.textContent = "";
    viewerMessage.style.display = "grid";
  }
}

/* ============================================================
   BUTTON EVENT LISTENERS
   ============================================================ */

document.querySelectorAll("[data-character]").forEach((button) => {
  button.addEventListener("click", () => {
    const characterId = button.dataset.character;

    console.log("Character button clicked:", characterId);

    openCharacter(characterId);
  });
});

/* CLOSE BUTTON */

if (modalClose) {
  modalClose.addEventListener(
    "click",
    closeCharacterViewer
  );
}

/* BACKDROP CLICK */

if (modalBackdrop) {
  modalBackdrop.addEventListener(
    "click",
    closeCharacterViewer
  );
}

/* ESCAPE KEY */

document.addEventListener("keydown", (event) => {
  if (
    event.key === "Escape" &&
    modal &&
    modal.classList.contains("open")
  ) {
    closeCharacterViewer();
  }
});

/* ============================================================
   INITIALISATION CHECK
   ============================================================ */

console.log("Nakhoda Ragam character viewer initialised.");
console.log("Available characters:", Object.keys(CHARACTERS));
