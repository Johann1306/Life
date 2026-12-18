import * as THREE from 'three';

// Configure scene lighting and return the light rig
export function setupLighting(scene) {
  // Soft sky/ground ambient fill
  const hemi = new THREE.HemisphereLight(0x8fa8c8, 0x4a3b2a, 0.6);
  scene.add(hemi);

  // Warm key light with shadows
  const key = new THREE.DirectionalLight(0xffe2b8, 2.0);
  key.position.set(5, 8, 4);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 0.5, far: 30 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.02;
  scene.add(key);

  // Cool rim light from behind, no shadows
  const rim = new THREE.DirectionalLight(0x6a8cff, 0.8);
  rim.position.set(-3, 5, -6);
  rim.castShadow = false;
  scene.add(rim);

  return { hemi, key, rim };
}