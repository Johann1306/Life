// P5-Scenery T02 : vent procédural partagé (uniforms uniques + patch shader).
//
// Principe : un seul objet d'uniforms `windUniforms` est référencé par TOUS les matériaux
// patchés via applyWind(). updateWind(t, dt) est appelé une fois par frame depuis tick()
// (avant renderer.render). uWindStrength = 0 => déformation nulle (végétation figée, test déterministe).
//
// Format attendu de l'attribute de géométrie `aWindWeight` (fourni par T03/T04) :
//   - 1 float par sommet : geometry.setAttribute('aWindWeight', new THREE.BufferAttribute(Float32Array, 1))
//     ou InstancedBufferAttribute(Float32Array, 1) pour un décalage par instance (1 float par instance).
//   - Valeur 0 à la base (aucun déplacement), 1 au sommet (déplacement maximal). Clampé dans le shader.
//   - Si l'attribute est absent, le shader WebGL lit 0 => objet statique (pas d'erreur).
//
// Phase par instance : dans le vertex shader, on hash la translation de `instanceMatrix`
// (colonne 3 : x*1.7 + z*2.3) quand USE_INSTANCING est défini ; sinon phase dérivée de la
// position locale (x*0.7 + z*0.9). Choix : instanceMatrix est déjà disponible dans le
// vertex shader three pour les InstancedMesh, donc zéro attribute supplémentaire et zéro CPU.

import * as THREE from 'three';

export const windUniforms = {
  uTime: { value: 0 },
  uWindStrength: { value: 0.35 },
  uWindDir: { value: new THREE.Vector2(1, 0) },
  uWindGust: { value: 0.5 }
};

const state = { strength: 0.35, directionDeg: 0, gust: 0.5 };

// Rafale lente : produit de deux sin => borné [0,1].
// T07 : rafales naturelles (sin produit) par défaut ; le slider "Vent : rafales" du panneau
// passe en mode manuel (setGustAuto(false)) et fige alors uWindGust sur la valeur demandée.
let gustAuto = true;

export function setGustAuto(auto) {
  gustAuto = !!auto;
}

export function isGustAuto() {
  return gustAuto;
}

export function updateWind(t, dt) {
  windUniforms.uTime.value = t;
  if (!gustAuto) return; // mode manuel : uWindGust piloté par setWind({gust})
  const gust = 0.5 + 0.5 * Math.sin(t * 0.37) * Math.sin(t * 0.13 + 1.7);
  windUniforms.uWindGust.value = Math.min(1, Math.max(0, gust));
  state.gust = windUniforms.uWindGust.value;
}

export function setWind({ strength, directionDeg, gust } = {}) {
  if (strength !== undefined) {
    state.strength = Math.min(1, Math.max(0, strength));
    windUniforms.uWindStrength.value = state.strength;
  }
  if (directionDeg !== undefined) {
    state.directionDeg = ((directionDeg % 360) + 360) % 360;
    const a = (state.directionDeg * Math.PI) / 180;
    windUniforms.uWindDir.value.set(Math.cos(a), Math.sin(a));
  }
  if (gust !== undefined) {
    // Force la rafale (figée) ; écrasée par updateWind() à la frame suivante si gust naturel actif.
    state.gust = Math.min(1, Math.max(0, gust));
    windUniforms.uWindGust.value = state.gust;
  }
}

export function getWindState() {
  return {
    strength: windUniforms.uWindStrength.value,
    directionDeg: state.directionDeg,
    gust: windUniforms.uWindGust.value,
    time: windUniforms.uTime.value,
    dir: windUniforms.uWindDir.value
  };
}

// GLSL : décalage horizontal dans le plan XZ, direction uWindDir, amplitude ∝ aWindWeight.
const WIND_GLSL = `
uniform float uTime;
uniform float uWindStrength;
uniform vec2 uWindDir;
uniform float uWindGust;
attribute float aWindWeight;
varying float vWindW;

vec3 windOffset(vec3 pos, float weight, float phase, float stiffness, float swayScale) {
  vWindW = weight;
  if (uWindStrength <= 0.0) return vec3(0.0);
  float w = clamp(weight, 0.0, 1.0);
  float stiff = max(stiffness, 0.01);
  // Amplitude : force globale * rafale * souplesse (swayScale / stiffness).
  float amp = uWindStrength * (0.4 + 0.6 * uWindGust) * swayScale / stiff;
  // Fréquence plus basse pour les matériaux raides (stiffness grand).
  float freq = 1.2 / sqrt(stiff);
  float wave = sin(uTime * freq + phase);
  float flutter = sin(uTime * freq * 1.7 + phase * 1.3 + pos.y * 0.5);
  // Profil de flexion : base (weight 0) jamais déplacée.
  float profile = pow(w, stiff);
  vec2 d = uWindDir;
  vec2 perp = vec2(-d.y, d.x);
  vec2 off = d * (wave * profile) + perp * (0.35 * flutter * profile * profile);
  return vec3(off.x, 0.0, off.y) * amp;
}
`;

/**
 * Patche un MeshStandardMaterial existant pour déformer le vertex selon le vent.
 * @param {THREE.MeshStandardMaterial} material
 * @param {{heightAxis?: 'x'|'y'|'z', stiffness?: number, swayScale?: number}} opts
 *   stiffness : 1 = neutre ; >1 = raide (arbre, amplitude réduite et profil concentré en haut) ;
 *               <1 = souple (herbe, amplitude augmentée). swayScale : multiplicateur d'amplitude.
 *   heightAxis : réservé (documentaire) — la hauteur de flexion est pilotée par aWindWeight.
 */
export function applyWind(material, { heightAxis = 'y', stiffness = 1, swayScale = 1 } = {}) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    // Uniforms partagés (même objet => une seule source de vérité).
    shader.uniforms.uTime = windUniforms.uTime;
    shader.uniforms.uWindStrength = windUniforms.uWindStrength;
    shader.uniforms.uWindDir = windUniforms.uWindDir;
    shader.uniforms.uWindGust = windUniforms.uWindGust;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>\n${WIND_GLSL}`
    );

    // Décalage après begin_vertex : transformed est encore en espace objet (instanceMatrix
    // appliqué plus tard dans project_vertex, donc l'offset suit l'orientation de l'instance).
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
{
  float windPhase;
  #ifdef USE_INSTANCING
    vec3 windInst = instanceMatrix[3].xyz;
    windPhase = windInst.x * 1.7 + windInst.z * 2.3;
  #else
    windPhase = position.x * 0.7 + position.z * 0.9;
  #endif
  transformed.xz += windOffset(position, aWindWeight, windPhase, ${Number(stiffness).toFixed(3)}, ${Number(swayScale).toFixed(3)}).xz;
}`
    );

    if (prev) prev(shader, renderer);
  };
  // stiffness/swayScale injectés en littéraux GLSL (fixes par matériau) ; la clé de cache
  // distingue les programmes pour que three ne réutilise pas celui d'un matériau identique non patché.
  material.customProgramCacheKey = () => 'wind' + stiffness + swayScale;
  if (material.userData) {
    material.userData.windStiffness = stiffness;
    material.userData.windSwayScale = swayScale;
  }
  material.needsUpdate = true;
}
