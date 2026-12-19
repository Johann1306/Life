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

  // P5-Scenery T05 : positionne la lumière clé en coordonnées sphériques azimut/élévation
  // (même formule que #lightSection dans src/editor/ui.js, r = 12) et renvoie la direction
  // normalisée (depuis l'origine vers le soleil) pour synchroniser le soleil visible.
  const KEY_RADIUS = 12;
  function setSunDirection(azDeg, elDeg) {
    const az = (azDeg * Math.PI) / 180;
    const el = (elDeg * Math.PI) / 180;
    key.position.set(
      KEY_RADIUS * Math.cos(el) * Math.sin(az),
      KEY_RADIUS * Math.sin(el),
      KEY_RADIUS * Math.cos(el) * Math.cos(az)
    );
    key.userData._az = azDeg;
    key.userData._el = elDeg;
    return key.position.clone().normalize();
  }

  return { hemi, key, rim, setSunDirection };
}