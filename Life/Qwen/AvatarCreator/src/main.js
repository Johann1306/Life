import * as THREE from 'three';
import { PixelRenderer } from './core/renderer.js';
import { setupLighting } from './core/lighting.js';
import { OrbitControlsMinimal } from './core/controls.js';
import { ControlPanel } from './editor/ui.js';
import { randomSpec } from './avatar/random.js';
import { validateSpec } from './avatar/schema.js';
import { buildAvatar } from './avatar/builder.js';
import { Crowd } from './avatar/crowd.js';
import { Animator } from './animation/animator.js';
import { FaceAnimator } from './animation/face.js';
import { getPivot } from './avatar/rig.js';

const canvas = document.getElementById('scene');
const renderer = new PixelRenderer(canvas);
renderer.setPixelSize(1); // pleine résolution par défaut (look net)

// Scène + brouillard
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a1a2e);
scene.fog = new THREE.Fog(0x1a1a2e, 10, 30);

// Caméra
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 100);
camera.position.set(4, 3, 6);

// Lumières + contrôles
const lights = setupLighting(scene);
const controls = new OrbitControlsMinimal(camera, canvas);
controls.target.set(0, 1, 0);
controls.update();

// Panneau d'édition
const panel = new ControlPanel({
  renderer, scene, camera, controls, lights,
  onCrowdCount: (n) => crowd.regenerate(n),
  spec: null, // rempli juste après (avatarSpec initial ci-dessous)
  onAvatarChange: applyAvatarSpec
});

// Sol
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(20, 20),
  new THREE.MeshStandardMaterial({ color: 0x4e6b3f, roughness: 1 })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// Props low-poly de test
const box = new THREE.Mesh(
  new THREE.BoxGeometry(1, 1, 1),
  new THREE.MeshStandardMaterial({ color: 0xd9773a, flatShading: true })
);
box.position.set(-1.2, 0.5, 0);
box.castShadow = true;
scene.add(box);

const sphere = new THREE.Mesh(
  new THREE.SphereGeometry(0.6, 8, 6),
  new THREE.MeshStandardMaterial({ color: 0xb0413e, flatShading: true })
);
sphere.position.set(1.2, 0.6, 0);
sphere.castShadow = true;
scene.add(sphere);

// Avatar P1 : spec aléatoire seedée + corps low-poly rigide
const avatarSeed = (Math.random() * 0xffffffff) >>> 0;
let avatarSpec = randomSpec(avatarSeed);
let avatar = buildAvatar(avatarSpec);
scene.add(avatar);
panel.setAvatarSpec(avatarSpec); // synchronise les widgets de la section Avatar
console.log('[Avatar] seed =', avatarSeed, avatarSpec);

// P3.2 : foule aléatoire en cercle autour du perso principal (rayon 3.5 m), regard vers le centre.
const crowd = new Crowd(scene, { count: 20, radius: 3.5, seed: (Math.random() * 0xffffffff) >>> 0 });
crowd.regenerate();

// P2 : machine à états walk <-> idle (W ou Espace pour basculer)
const animator = new Animator(avatar);
const stateBadge = document.createElement('div');
stateBadge.id = 'anim-state';
stateBadge.style.cssText =
  'position:fixed;left:12px;bottom:12px;padding:4px 10px;font:12px monospace;' +
  'color:#eee;background:rgba(0,0,0,.5);border-radius:4px;pointer-events:none;z-index:10';
document.body.appendChild(stateBadge);
function refreshState() {
  stateBadge.textContent = 'État : ' + animator.state + '  [W / Espace : basculer]';
}
function toggleAnim() {
  if (!avatarSpec.animations.walk) return; // désactivé dans le panneau
  animator.toggle();
  refreshState();
}
addEventListener('keydown', (e) => {
  if (e.repeat || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.code === 'KeyW' || e.code === 'Space') {
    e.preventDefault();
    toggleAnim();
  }
});
refreshState();

// P3 : visage vivant (clignement, saccades de regard, tête, bouche qui parle)
let face = new FaceAnimator(avatar, avatarSpec);

// P4 : reconstruction complète de l'avatar quand la spec change dans le panneau.
// Libère l'ancien groupe three.js (géométries + matériaux) avant de remplacer.
function disposeObject(obj) {
  obj.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry?.dispose();
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) m?.dispose?.();
  });
}

function applyAvatarSpec(spec) {
  avatarSpec = validateSpec(spec);
  disposeObject(avatar);
  scene.remove(avatar);
  avatar = buildAvatar(avatarSpec);
  scene.add(avatar);

  // Animations : rebranchées sur le nouveau rig.
  animator.setRoot(avatar);
  animator.setEnabled(avatarSpec.animations.idle);
  animator.setTarget(avatarSpec.animations.walk ? 'walk' : 'idle');
  refreshState();
  face = new FaceAnimator(avatar, avatarSpec);

  // Caméra : recentre la cible sur la nouvelle tête (orbite conservée).
  avatar.updateMatrixWorld(true);
  const headPivot = getPivot(avatar, 'head');
  if (headPivot) controls.target.copy(headPivot.getWorldPosition(new THREE.Vector3()));
}

// P3.1 : cadrage initial en plan rapproché du visage (zoom/ORBITE ensuite possibles).
{
  const headPivot = getPivot(avatar, 'head');
  avatar.updateMatrixWorld(true);
  const headPos = headPivot
    ? headPivot.getWorldPosition(new THREE.Vector3())
    : new THREE.Vector3(0, 1.6, 0);
  controls.target.copy(headPos);
  controls.minDistance = 0.3;
  // Léger décentrement : orbite ~15° + vue légèrement de dessus (règle des tiers).
  controls.theta = 0.26;
  controls.phi = 1.48;
  controls.radius = 0.6;
  controls.update();
}

// Redimensionnement
function onResize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', onResize);
onResize();

// Boucle de rendu
const clock = new THREE.Clock();
let lastT = 0;
function tick() {
  requestAnimationFrame(tick);
  if (panel.state.autoRotate) controls.theta += panel.state.autoRotateSpeed;
  controls.update();
  const t = clock.getElapsedTime();
  const dt = t - lastT;
  lastT = t;
  animator.update(t, dt); // idle (respiration + micro-tête) <-> walk
  face.update(t, dt); // P3 : clignement, regard, tête, bouche (après l'Animator)
  renderer.render(scene, camera);
}
tick();