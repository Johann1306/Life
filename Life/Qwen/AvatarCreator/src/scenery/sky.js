// P5-Scenery T05 : ciel, soleil, nuages.
//
// Choix techniques documentés :
// - Dôme : SphereGeometry(90,24,12) BackSide + ShaderMaterial dégradé 3 bandes + halo solaire.
//   Colorspace : le post-process (src/core/renderer.js) fait lui-même pow(1/2.2) sur la RT ;
//   les couleurs sont passées en espace LINÉAIRE (new THREE.Color('#hex') est déjà linéarisé
//   par ColorManagement) => cohérent avec les MeshBasicMaterial/MeshLambertMaterial de la scène.
// - scene.background (Color) est LAISSÉ tel quel : occulté par le dôme (renderOrder -100,
//   depthWrite false). Le widget "Couleur fond" de #envSection continue de fonctionner (T07 le branchera).
// - Nuages : 1 InstancedMesh (icosaèdes detail 0 aplatis) + MeshLambertMaterial flatShading, fog:false.
//   Le patch "Matériaux" du panneau (forEachMaterial) ne cible que MeshStandard/Physical => non affecté.
//   userData.locked = true sur tous les matériaux (flag anti-patch, voir T07).
// - Dérive des nuages : translation dans le plan XZ le long de windUniforms.uWindDir, vitesse ∝
//   uWindStrength (vent T02). Vent nul => nuages figés (déterminisme). Placement : mulberry32(SCENERY_SEED).

import * as THREE from 'three';
import { SCENERY_SEED } from './config.js';
import { windUniforms } from './wind.js';
import { mulberry32 } from '../avatar/random.js';

function range(rng, min, max) { return min + (max - min) * rng(); }

const ZERO = new THREE.Vector3(0, 0, 0);

const DEFAULT_COLORS = {
  top: '#5a8fd0',
  horizon: '#f2d9b0',
  below: '#2b2540',
  sun: '#fff2c8',
  cloud: '#f4efe6'
};

const DOME_VERT = /* glsl */`
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const DOME_FRAG = /* glsl */`
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uBelow;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
varying vec3 vWorld;
void main() {
  vec3 d = normalize(vWorld - cameraPosition);
  float h = d.y;
  // 3 bandes : zénith -> horizon -> sous-horizon (continu en h=0).
  vec3 upper = mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.55));
  vec3 lower = mix(uHorizon, uBelow, smoothstep(0.0, -0.3, h));
  vec3 col = h >= 0.0 ? upper : lower;
  // Halo autour de la direction du soleil (dot(viewDir, sunDir)).
  float s = max(dot(d, normalize(uSunDir)), 0.0);
  col += uSunColor * (pow(s, 6.0) * 0.30 + pow(s, 48.0) * 0.55);
  gl_FragColor = vec4(col, 1.0);
}`;

export class Sky {
  /**
   * @param {THREE.Scene} scene
   * @param {{sunDirection?: THREE.Vector3, camera?: THREE.Camera, cloudCount?: number,
   *          seed?: number, colors?: Partial<typeof DEFAULT_COLORS>}} opts
   */
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.camera = opts.camera || null;
    this.colors = { ...DEFAULT_COLORS, ...(opts.colors || {}) };

    this.group = new THREE.Group();
    this.group.name = 'sky';
    scene.add(this.group);

    this.#buildDome(opts.sunDirection || new THREE.Vector3(5, 8, 4));
    this.#buildSun(opts.sunDirection || new THREE.Vector3(5, 8, 4));
    this.cloudCount = opts.cloudCount ?? 10;
    this.setSeed(this.seed ?? SCENERY_SEED);
    this.setSunDirection(opts.sunDirection || new THREE.Vector3(5, 8, 4));
  }

  /**
   * T08 : seed des nuages — régénère le placement (angles/rayons/hauteurs/puffs) de façon
   * déterministe. Appelé par le panneau « Décor » quand le seed global change (avant T08,
   * le seed était figé à la construction). Coût négligeable (~10 nuages).
   * @param {number} seed
   */
  setSeed(seed) {
    this.seed = seed >>> 0;
    this.#buildClouds(this.cloudCount);
    return this.seed;
  }

  // ---------------------------------------------------------------- dôme
  #buildDome(sunDir) {
    const c = this.colors;
    this.domeMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTop: { value: new THREE.Color(c.top) },
        uHorizon: { value: new THREE.Color(c.horizon) },
        uBelow: { value: new THREE.Color(c.below) },
        uSunColor: { value: new THREE.Color(c.sun) },
        uSunDir: { value: sunDir.clone().normalize() }
      },
      vertexShader: DOME_VERT,
      fragmentShader: DOME_FRAG,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
      depthTest: true
    });
    this.domeMaterial.userData.locked = true;
    this.domeGeometry = new THREE.SphereGeometry(90, 24, 12);
    this.dome = new THREE.Mesh(this.domeGeometry, this.domeMaterial);
    this.dome.renderOrder = -100;
    this.dome.frustumCulled = false;
    this.group.add(this.dome);
  }

  // ---------------------------------------------------------------- soleil
  #buildSun(sunDir) {
    this.sunMaterial = new THREE.MeshBasicMaterial({
      color: new THREE.Color(this.colors.sun),
      fog: false,
      depthWrite: false,
      transparent: false
    });
    this.sunMaterial.userData.locked = true;
    this.sunGeometry = new THREE.CircleGeometry(3.5, 20);
    this.sun = new THREE.Mesh(this.sunGeometry, this.sunMaterial);
    this.sun.renderOrder = -90;
    this.group.add(this.sun);

    // Halo additif doux autour du disque ( Billboard : quaternion caméra copié dans update()).
    this.sunGlowMaterial = new THREE.MeshBasicMaterial({
      color: new THREE.Color(this.colors.sun),
      fog: false,
      depthWrite: false,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending
    });
    this.sunGlowMaterial.userData.locked = true;
    this.sunGlowGeometry = new THREE.CircleGeometry(11, 20);
    this.sunGlow = new THREE.Mesh(this.sunGlowGeometry, this.sunGlowMaterial);
    this.sunGlow.renderOrder = -91;
    this.group.add(this.sunGlow);

    this.sunDir = sunDir.clone().normalize();
  }

  // ---------------------------------------------------------------- nuages
  #buildClouds(count) {
    const rng = mulberry32(this.seed ^ 0x5eed);
    // Puff par nuage : 3-5 icosaèdes detail 0, r 2..5, aplatis en y.
    const clouds = [];
    for (let i = 0; i < count; i++) {
      const angle = rng() * Math.PI * 2;
      const radius = range(rng, 40, 80);
      const height = range(rng, 25, 45);
      const nPuffs = 3 + Math.floor(rng() * 3);
      const puffs = [];
      for (let p = 0; p < nPuffs; p++) {
        puffs.push({
          ox: range(rng, -6, 6),
          oy: range(rng, -0.8, 0.8),
          oz: range(rng, -3, 3),
          r: range(rng, 2, 5),
          rot: rng() * Math.PI * 2,
          tint: range(rng, 0.88, 1.0) // variation blanc cassé
        });
      }
      clouds.push({
        x: Math.cos(angle) * radius,
        z: Math.sin(angle) * radius,
        y: height,
        speed: range(rng, 0.5, 1.3), // multiplicateur de vitesse par nuage
        puffs
      });
    }
    this.clouds = clouds;

    const total = clouds.reduce((n, c) => n + c.puffs.length, 0);
    this.puffCount = total;
    // T07 : densité de nuages (0..1) — voir setCloudDensity().
    this.cloudDensity = 1;
    this.totalPuffs = total;
    // T08 : géo/matéria nuages créés UNE seule fois (pas de fuite quand setSeed rappelle #buildClouds).
    if (!this.cloudGeometry) this.cloudGeometry = new THREE.IcosahedronGeometry(1, 0);
    if (!this.cloudMaterial) {
      this.cloudMaterial = new THREE.MeshLambertMaterial({
        color: new THREE.Color(this.colors.cloud),
        flatShading: true,
        fog: false
      });
      this.cloudMaterial.userData.locked = true;
    }
    const oldMesh = this.cloudMesh;
    this.cloudMesh = new THREE.InstancedMesh(this.cloudGeometry, this.cloudMaterial, total);
    this.cloudMesh.frustumCulled = false;
    this.cloudMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // T08 : remplace l'ancien InstancedMesh de nuages s'il existe (setSeed / re-setCloudCount).
    if (oldMesh) {
      oldMesh.removeFromParent();
      oldMesh.dispose();
    }
    // Couleur légèrement variable par puff (instanceColor).
    const col = new THREE.Color();
    let idx = 0;
    for (const c of clouds) {
      for (const p of c.puffs) {
        col.set(this.colors.cloud).multiplyScalar(p.tint);
        this.cloudMesh.setColorAt(idx, col);
        idx++;
      }
    }
    if (this.cloudMesh.instanceColor) this.cloudMesh.instanceColor.needsUpdate = true;
    this.group.add(this.cloudMesh);
    this.#updateCloudMatrices();
  }

  #updateCloudMatrices() {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    let idx = 0;
    for (const c of this.clouds) {
      for (const p of c.puffs) {
        pos.set(c.x + p.ox, c.y + p.oy, c.z + p.oz);
        e.set(0, p.rot, 0);
        q.setFromEuler(e);
        scl.set(p.r, p.r * 0.45, p.r);
        m.compose(pos, q, scl);
        this.cloudMesh.setMatrixAt(idx++, m);
      }
    }
    this.cloudMesh.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- API publique
  /** Direction du soleil (normalisée) : déplace le disque + met à jour le halo du dôme. */
  setSunDirection(dir) {
    this.sunDir = dir.clone().normalize();
    this.domeMaterial.uniforms.uSunDir.value.copy(this.sunDir);
    this.#placeSun();
  }

  // Dôme + soleil ancrés à la caméra : la caméra far=100 rognerait un dôme/soleil monde
  // (rayon 85-90) dès que la caméra s'éloigne de l'origine (maxDistance=20 => 105+). En les
  // suivant, leur distance caméra reste exactement 85/90 < far. Les nuages restent monde.
  #placeSun() {
    const base = this.camera ? this.camera.position : ZERO;
    this.dome.position.copy(base);
    this.sun.position.copy(base).addScaledVector(this.sunDir, 85);
    this.sunGlow.position.copy(this.sun.position);
  }

  /**
   * T07 : densité de nuages 0..1 (défaut 1). Implémentation par `InstancedMesh.count` :
   * les puffs d'un même nuage sont contigus dans le buffer, donc on masque un nombre entier
   * de nuages (éventuellement le dernier partiellement). Coût ~0 (pas de reconstruction).
   * @param {number} n 0..1
   * @returns {number} nombre de puffs réellement dessinés
   */
  setCloudDensity(n) {
    const d = Math.min(1, Math.max(0, Number(n) || 0));
    this.cloudDensity = d;
    const count = Math.round(this.totalPuffs * d);
    this.cloudMesh.count = count;
    return count;
  }

  /** Recouleur à chaud : { top, horizon, below, sun, cloud }. */
  setColors({ top, horizon, below, sun, cloud } = {}) {
    if (top !== undefined) { this.colors.top = top; this.domeMaterial.uniforms.uTop.value.set(top); }
    if (horizon !== undefined) { this.colors.horizon = horizon; this.domeMaterial.uniforms.uHorizon.value.set(horizon); }
    if (below !== undefined) { this.colors.below = below; this.domeMaterial.uniforms.uBelow.value.set(below); }
    if (sun !== undefined) {
      this.colors.sun = sun;
      this.domeMaterial.uniforms.uSunColor.value.set(sun);
      this.sunMaterial.color.set(sun);
      this.sunGlowMaterial.color.set(sun);
    }
    if (cloud !== undefined) {
      this.colors.cloud = cloud;
      this.cloudMaterial.color.set(cloud);
      const col = new THREE.Color();
      let idx = 0;
      for (const c of this.clouds) {
        for (const p of c.puffs) {
          col.set(cloud).multiplyScalar(p.tint);
          this.cloudMesh.setColorAt(idx++, col);
        }
      }
      if (this.cloudMesh.instanceColor) this.cloudMesh.instanceColor.needsUpdate = true;
    }
  }

  /**
   * Dérive des nuages le long de uWindDir (vent T02), vitesse ∝ uWindStrength.
   * Wrap quand la projection sur l'axe du vent dépasse le rayon max (80 m).
   */
  update(t, dt = 0) {
    if (!this.clouds || !this.clouds.length) return;
    const strength = windUniforms.uWindStrength.value;
    const dir = windUniforms.uWindDir.value; // (cos a, sin a) => plan XZ
    const maxR = 80;
    let moved = false;
    if (strength > 0 && dt > 0) {
      for (const c of this.clouds) {
        const step = strength * c.speed * dt * 1.5; // m/s de dérive
        c.x += dir.x * step;
        c.z += dir.y * step;
        // Wrap : projection sur l'axe du vent bornée à [-maxR, maxR].
        let s = c.x * dir.x + c.z * dir.y;
        if (s > maxR) {
          s -= 2 * maxR;
          moved = true;
        } else if (s < -maxR) {
          s += 2 * maxR;
          moved = true;
        }
        // Reconstruit la position : composante le long du vent = s, composante perpendiculaire conservée.
        const perpX = c.x - s * dir.x;
        const perpZ = c.z - s * dir.y;
        c.x = s * dir.x + perpX;
        c.z = s * dir.y + perpZ;
      }
      moved = true; // les matrices changent à chaque frame quand le vent souffle
    }
    if (moved) this.#updateCloudMatrices();

    // Dôme + soleil ancrés à la caméra (voir #placeSun) ; billboard : quaternion copié.
    if (this.camera) {
      this.#placeSun();
      this.sun.quaternion.copy(this.camera.quaternion);
      this.sunGlow.quaternion.copy(this.camera.quaternion);
    }
  }

  dispose() {
    this.scene.remove(this.group);
    for (const g of [this.domeGeometry, this.sunGeometry, this.sunGlowGeometry, this.cloudGeometry]) g?.dispose();
    for (const m of [this.domeMaterial, this.sunMaterial, this.sunGlowMaterial, this.cloudMaterial]) m?.dispose();
    this.cloudMesh?.dispose();
    this.clouds = [];
  }
}