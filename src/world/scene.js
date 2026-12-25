import * as THREE from "three/webgpu";

export function freezeStaticTransforms(root) {
  root.traverse((object) => {
    object.matrixAutoUpdate = false;
    object.updateMatrix();
  });
  root.updateMatrixWorld(true);
}

export function addModel(scene, model) {
  scene.add(model);
  freezeStaticTransforms(model);
  return model.position.clone();
}

export function createScene() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9eafb5);

  const SHADOW_EXTENT = 360;
  const SUN_DISTANCE = 150;

  const sunLight = new THREE.DirectionalLight("#d8e2df", 3.2);
  sunLight.position.set(35, 65, 25);
  sunLight.target.position.set(0, 0, 0);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(4096, 4096);
  sunLight.shadow.camera.near = 1;
  sunLight.shadow.camera.far = SUN_DISTANCE + SHADOW_EXTENT * 2;
  sunLight.shadow.camera.left = -SHADOW_EXTENT;
  sunLight.shadow.camera.right = SHADOW_EXTENT;
  sunLight.shadow.camera.top = SHADOW_EXTENT;
  sunLight.shadow.camera.bottom = -SHADOW_EXTENT;
  sunLight.shadow.camera.updateProjectionMatrix();
  sunLight.shadow.bias = -0.001;
  sunLight.shadow.normalBias = 0.009;
  sunLight.shadow.intensity = 0.75;
  sunLight.shadow.autoUpdate = false;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const fillLight = new THREE.DirectionalLight("#b8cbd0", 1.45);
  fillLight.position.set(-28, 36, -20);
  fillLight.target.position.set(0, 0, 0);
  fillLight.castShadow = false;
  scene.add(fillLight);
  scene.add(fillLight.target);

  // Soft sky-to-ground bounce so alleyways and building faces are brightly lit.
  const hemiLight = new THREE.HemisphereLight(0xc2d1d4, 0x46534f, 0.92);
  scene.add(hemiLight);

  const sunState = {
    intensity: sunLight.intensity,
    shadowIntensity: sunLight.shadow.intensity,
    color: `#${sunLight.color.getHexString()}`,
    x: sunLight.position.x,
    y: sunLight.position.y,
    z: sunLight.position.z,
  };

  function applySun() {
    sunLight.intensity = sunState.intensity;
    sunLight.shadow.intensity = sunState.shadowIntensity;
    sunLight.color.set(sunState.color);
    sunLight.position.set(sunState.x, sunState.y, sunState.z);
    sunLight.target.updateMatrixWorld();
  }

  applySun();

  return { scene, sunLight, fillLight, sunState, applySun };
}
