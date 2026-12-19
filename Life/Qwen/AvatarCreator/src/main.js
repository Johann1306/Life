import * as THREE from 'three';
import { PixelRenderer } from './core/renderer.js';
import { PerfMonitor } from './core/perf-monitor.js';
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
import { SCENERY_SEED, FOG_NEAR, FOG_FAR } from './scenery/config.js';
import { Terrain } from './scenery/terrain.js';
import { updateWind, applyWind, setWind, getWindState } from './scenery/wind.js';
import { Forest } from './scenery/forest.js';
import { GroundCover } from './scenery/groundcover.js';
import { Sky } from './scenery/sky.js';
import { Mountains } from './scenery/mountains.js';

const canvas = document.getElementById('scene');
const renderer = new PixelRenderer(canvas);
renderer.setPixelSize(1); // pleine résolution par défaut (look net)

// Scène + brouillard
// P100 : moniteur de performance (FPS, mémoire, draw calls, scène). Togglable avec F.
const perfMonitor = new PerfMonitor({ renderer, scene: null, options: { enabled: true } });
window.__sceneryPerf = perfMonitor; // debug : perfMonitor.setOptions({...}), .stop(), .toggle()

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a1a2e);
perfMonitor.setScene(scene); // P100 : stats de scène (objets, instances, lumières)
// T06 : fog étendue (FOG_NEAR/FOG_FAR, config.js) — les montagnes (fog:false) forment l'horizon.
scene.fog = new THREE.Fog(0x1a1a2e, FOG_NEAR, FOG_FAR);

// Caméra
// T06 : far relevé à 200 (l'anneau lointain à rayon 80 peut être à ~130 m d'une caméra à radius 50).
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 200);
camera.position.set(4, 3, 6);

// Lumières + contrôles
const lights = setupLighting(scene);
const controls = new OrbitControlsMinimal(camera, canvas);
controls.target.set(0, 1, 0);
controls.update();

// T05 : ciel/soleil/nuages (instancié plus bas, référencé par le callback des sliders clé).
let sky = null;

// T07 : façade "Décor" passée au ControlPanel. Les systèmes scenery sont instanciés plus bas :
// on utilise des getters (pas de TDZ : le panneau ne les touche qu'au moment des widgets).
const scenery = {
  get forest() { return forest; },
  get groundcover() { return groundcover; },
  get sky() { return sky; },
  get mountains() { return mountains; },
  wind: { setWind, getWindState }
};

// Sol : terrain low-poly procédural (clairière plane rayon ~5 m + relief doux vers l'extérieur)
const terrain = new Terrain(scene, { seed: SCENERY_SEED });
window.__scenery = { terrain, scene, camera, controls, renderer }; // contrôle console (heightAt, debug vent T02, info.render.calls)

// T03 : forêt low-poly instancée dans l'anneau [CLEARING_RADIUS+1 .. 26] m, posée sur le terrain.
const forest = new Forest(scene, { seed: SCENERY_SEED, density: 1, heightAt: terrain.heightAt });
window.__scenery.forest = forest; // debug : forest.count, placementHash(), setWind({...}), regenerate(d)

// T04 : couverture végétale basse (herbe, fleurs, buissons, rochers) instancée, posée sur le terrain.
// Herbe/fleurs absents du disque rayon 4 m (foule) ; buissons en lisière de clairière.
const groundcover = new GroundCover(scene, { seed: SCENERY_SEED, density: 1, heightAt: terrain.heightAt });
window.__scenery.groundcover = groundcover; // debug : groundcover.counts, placementHash(), regenerate(d)

// T05 : ciel dégradé (dôme BackSide), disque de soleil billboard + halo, nuages low-poly instanciés
// dérivants avec le vent (wind T02). Le dôme occulte scene.background (laissé en Color).
sky = new Sky(scene, { sunDirection: lights.key.position.clone().normalize(), camera });
window.__scenery.sky = sky; // debug : sky.setSunDirection(v3), sky.setColors({...}), sky.puffCount

// T06 : 2 anneaux de silhouettes de montagnes enneigées (fog:false, vertex colors, renderOrder -50).
const mountains = new Mountains(scene, { seed: SCENERY_SEED });
window.__scenery.mountains = mountains; // debug : mountains.regenerate(seed), dispose()

// Panneau d'édition (T07 : créé APRÈS les systèmes scenery — les getters de `scenery` sont
// lus à la construction des widgets, d'où l'ordre ; pas de TDZ).
const panel = new ControlPanel({
  renderer, scene, camera, controls, lights,
  onCrowdCount: (n) => crowd.regenerate(n),
  spec: null, // rempli juste après (avatarSpec initial ci-dessous)
  onAvatarChange: applyAvatarSpec,
  onSunDirection: (dir) => sky?.setSunDirection(dir), // T05 : soleil visible suit Azimuth/Élévation clé
  scenery // T07 : section "Décor" du panneau
});
window.__scenery.wind = { setWind, getWindState }; // T07 : vent (uniforms partagés)
window.__scenery.setSkyColors = (c) => sky.setColors(c); // T07 : recouleur ciel à chaud
// T08 : le renderer three sous-jacent est accessible via window.__scenery.renderer.renderer
// (PixelRenderer ne l'expose pas publiquement). NOTE : info.render.calls/triangles lu après
// renderer.render() vaut 1 (le dernier rendu est le quad post-process) ; pour mesurer la scène,
// mettre renderer.renderer.info.autoReset = false et lire après un rAF.

// Props low-poly de test
const box = new THREE.Mesh(
  new THREE.BoxGeometry(1, 1, 1),
  new THREE.MeshStandardMaterial({ color: 0xd9773a, flatShading: true })
);

// T02 (démo temporaire du vent) : aWindWeight = 0 à la base, 1 au sommet (espace objet local y).
function addWindWeight(geo, axis = 'y') {
  const pos = geo.attributes.position;
  const w = new Float32Array(pos.count);
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < pos.count; i++) { const v = pos[axis === 'y' ? 'getY' : axis === 'x' ? 'getX' : 'getZ'](i); min = Math.min(min, v); max = Math.max(max, v); }
  const span = max - min || 1;
  for (let i = 0; i < pos.count; i++) { const v = pos[axis === 'y' ? 'getY' : axis === 'x' ? 'getX' : 'getZ'](i); w[i] = (v - min) / span; }
  geo.setAttribute('aWindWeight', new THREE.BufferAttribute(w, 1));
}
addWindWeight(box.geometry);
applyWind(box.material, { stiffness: 1, swayScale: 1 });

const sphere = new THREE.Mesh(
  new THREE.SphereGeometry(0.6, 8, 6),
  new THREE.MeshStandardMaterial({ color: 0xb0413e, flatShading: true })
);
sphere.position.set(1.2, 0.6, 0);
sphere.castShadow = true;
scene.add(sphere);
addWindWeight(sphere.geometry);
applyWind(sphere.material, { stiffness: 1, swayScale: 1 });

// Avatar P1 : spec aléatoire seedée + corps low-poly rigide
const avatarSeed = (Math.random() * 0xffffffff) >>> 0;
let avatarSpec = randomSpec(avatarSeed);
let avatar = buildAvatar(avatarSpec);
scene.add(avatar);
panel.setAvatarSpec(avatarSpec); // synchronise les widgets de la section Avatar
console.log('[Avatar] seed =', avatarSeed, avatarSpec);

// P3.2 : foule aléatoire en cercle autour du perso principal (rayon 3.5 m), regard vers le centre.
// T08 : exposée pour debug perf (crowd.count, crowd.regenerate(n)) — la foule n'est PAS instanciée
// (N Group complets => la majorité des draw calls ; voir JOURNAL, piste P6).
const crowd = new Crowd(scene, { count: 20, radius: 3.5, seed: (Math.random() * 0xffffffff) >>> 0 });
crowd.regenerate();
window.__scenery.crowd = crowd;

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
  crowd.update(t); // P100 : idle de la foule (phase décalée par perso)
  face.update(t, dt); // P3 : clignement, regard, tête, bouche (après l'Animator)
  updateWind(t, dt); // T02 : vent partagé (avant le rendu)
  sky.update(t, dt); // T05 : dérive des nuages (vent) + billboard soleil
  renderer.render(scene, camera);
  perfMonitor.frame(); // P100 : compte la frame + lit info.render (après rendu, avant reset)
}
tick();