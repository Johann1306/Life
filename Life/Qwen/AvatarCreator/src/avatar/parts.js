/**
 * parts.js — Fabriques de pièces de visage low-poly (P3).
 *
 * Chaque pièce est un groupe d'Object3D nommés, posé dans le repère du pivot
 * 'head' (origine au centre de la tête, face vers +z, taille de tête = S).
 * Aucun skinning : pièces rigides, flatShading, attachées au pivot head.
 *
 * Noms exposés (cherchés par face.js via getPivot) :
 *   eyes, eyeL, eyeR, brows, browL, browR, nose, mouth, earL, earR, beard, hair.
 */

import * as THREE from 'three';

// --- utilitaires ---------------------------------------------------------

export function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    flatShading: true,
    roughness: opts.roughness ?? 0.9,
    metalness: 0.0
  });
}

export function box(w, h, d, material) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.castShadow = true;
  return m;
}

export function pivot(name, parent, x = 0, y = 0, z = 0) {
  const o = new THREE.Object3D();
  o.name = name;
  o.position.set(x, y, z);
  // parent peut être null : les fabriques construisent d'abord le groupe,
  // puis buildFace l'attache au pivot 'head'.
  if (parent) parent.add(o);
  return o;
}

// Dimensions de base des yeux (en fraction de S, taille de tête).
const EYE_BASE = 0.15;      // largeur/hauteur d'un œil rond
const EYE_GAP = 0.25;       // demi-écart entre les yeux (spacing = 1)
const FACE_Z = 0.5;         // plan de la face avant (légèrement devant le mesh)

// --- yeux ----------------------------------------------------------------

/**
 * Yeux : groupe 'eyes' contenant deux pivots 'eyeL'/'eyeR' (l'animation de
 * clignement scale leur scale.y ; le regard décale leur position.x).
 * Formes : round (cube), narrow (fente fine), wide (grand plat), closed (trait).
 */
export function makeEyes(spec) {
  const f = spec.face.eyes;
  const group = pivot('eyes', null);
  const size = f.size;
  const gap = EYE_GAP * spec.face.eyes.spacing;

  // Dimensions par forme (largeur, hauteur, saillie) en fraction de S.
  const dims = {
    round: [EYE_BASE, EYE_BASE, 0.06],
    narrow: [EYE_BASE * 1.3, EYE_BASE * 0.35, 0.05],
    wide: [EYE_BASE * 1.5, EYE_BASE * 0.7, 0.05],
    closed: [EYE_BASE * 1.2, EYE_BASE * 0.15, 0.04]
  }[f.shape] || [EYE_BASE, EYE_BASE, 0.06];

  const eyeMat = mat(spec.body.colors.eyes, { roughness: 0.4 });
  const scleraMat = mat('#efe6d8');

  for (const sx of [1, -1]) {
    const p = pivot(sx > 0 ? 'eyeL' : 'eyeR', group, sx * gap * size, 0, FACE_Z);
    const w = dims[0] * size;
    const h = dims[1] * size;

    // Blanc des yeux (sauf forme fermée : simple trait sombre).
    if (f.shape !== 'closed') {
      const sclera = box(w * 1.35, h * 1.35, dims[2] * 0.6, scleraMat);
      p.add(sclera);
    }
    const iris = box(w, h, dims[2], eyeMat);
    iris.position.z = dims[2] * 0.3;
    p.add(iris);
  }
  return group;
}

// --- sourcils ----------------------------------------------------------------

/** Sourcils : groupe 'brows' avec 'browL'/'browR' (rotation.z = expression). */
export function makeEyebrows(spec) {
  const f = spec.face.eyebrows;
  const group = pivot('brows', null);
  if (f.shape === 'none') return group;

  const hairMat = mat(spec.hair.color);
  const w = 0.2 * spec.face.eyes.size;
  const h = 0.04;
  const gap = EYE_GAP * spec.face.eyes.spacing * spec.face.eyes.size;
  const y = 0.13 * spec.face.eyes.size;

  for (const sx of [1, -1]) {
    const p = pivot(sx > 0 ? 'browL' : 'browR', group, sx * gap, y, FACE_Z);
    const b = box(w, h, 0.04, hairMat);
    // Inclinaison par défaut selon la forme + angle libre du spec.
    let tilt = 0;
    if (f.shape === 'angled') tilt = -sx * 0.35;
    if (f.shape === 'arched') tilt = sx * 0.15;
    p.rotation.z = tilt + sx * f.angle * 0.5;
    if (f.shape === 'arched') {
      // Sourcil arqué : second segment remonté vers l'extérieur.
      const tip = box(w * 0.5, h, 0.04, hairMat);
      tip.position.set(sx * w * 0.55, h * 1.5, 0);
      p.add(tip);
    }
    p.add(b);
  }
  return group;
}

// --- nez ----------------------------------------------------------------------

/** Nez : petit volume sur la face avant. none/small/hooked/broad. */
export function makeNose(spec) {
  const group = pivot('nose', null);
  const shape = spec.face.nose.shape;
  if (shape === 'none') return group;

  // Teinte légèrement plus foncée que la peau pour le relief.
  const skin = new THREE.Color(spec.body.colors.skin).multiplyScalar(0.88);
  const m = mat('#' + skin.getHexString());

  // Ordre vertical (haut -> bas) : yeux (0) > nez (NOSE_Y) > moustache > bouche > menton.
  const NOSE_Y = -0.03; // légèrement sous la ligne des yeux
  let nose;
  if (shape === 'broad') {
    nose = box(0.12, 0.07, 0.06, m);
    nose.position.set(0, NOSE_Y, FACE_Z + 0.02);
  } else if (shape === 'hooked') {
    // Deux cubes : pont droit + pointe baissée (profil crochu vu de face : décalé en bas).
    const bridge = box(0.05, 0.1, 0.05, m);
    bridge.position.set(0, NOSE_Y + 0.05, FACE_Z + 0.02);
    const tip = box(0.06, 0.05, 0.08, m);
    tip.position.set(0, NOSE_Y, FACE_Z + 0.03);
    group.add(bridge, tip);
    return group;
  } else {
    nose = box(0.06, 0.06, 0.06, m);
    nose.position.set(0, NOSE_Y, FACE_Z + 0.02);
  }
  group.add(nose);
  return group;
}

// --- bouche ---------------------------------------------------------------------

/**
 * Bouche : pivot 'mouth' (l'animation de parole scale/décale ce pivot).
 * neutral (trait), smile/frown (deux traits en V/Λ), open (cavité sombre).
 */
export function makeMouth(spec) {
  const group = pivot('mouth', null);
  const shape = spec.face.mouth.shape;
  const dark = mat('#3a1f1c');
  const y = -0.16; // sous la moustache (-0.085) et au-dessus du menton de barbe
  group.position.set(0, y, FACE_Z + 0.01);

  if (shape === 'open') {
    const hole = box(0.12, 0.08, 0.03, dark);
    group.add(hole);
  } else if (shape === 'smile' || shape === 'frown') {
    const up = shape === 'smile' ? 1 : -1;
    for (const sx of [1, -1]) {
      const seg = box(0.07, 0.025, 0.03, dark);
      seg.position.set(sx * 0.035, 0, 0);
      seg.rotation.z = sx * up * 0.35;
      group.add(seg);
    }
  } else {
    group.add(box(0.1, 0.025, 0.03, dark));
  }
  return group;
}

// --- oreilles --------------------------------------------------------------------

/** Oreilles : 'earL'/'earR' dans un groupe 'ears'. small (cube), pointed (pyramide). */
export function makeEars(spec) {
  const group = pivot('ears', null);
  const shape = spec.face.ears.shape;
  if (shape === 'none') return group;

  const skin = mat(spec.body.colors.skin);
  const x = 0.5 * 1.0; // bord de la tête (tête ≈ S de large)
  for (const sx of [1, -1]) {
    const p = pivot(sx > 0 ? 'earL' : 'earR', group, sx * x, 0.02, 0);
    let ear;
    if (shape === 'pointed') {
      // Pyramide à 4 faces (CylinderGeometry 4 segments) pointant vers l'extérieur/haut.
      ear = new THREE.Mesh(new THREE.CylinderGeometry(0, 0.05, 0.12, 4), skin);
      ear.rotation.z = -sx * Math.PI / 2;
      ear.rotation.y = Math.PI / 4;
      ear.castShadow = true;
    } else {
      ear = box(0.04, 0.08, 0.06, skin);
    }
    p.add(ear);
  }
  return group;
}

// --- barbe ----------------------------------------------------------------------------

/** Barbe : 'beard'. stubble (couche sombre sur le menton), full (menton + joues + longue). */
export function makeBeard(spec) {
  const group = pivot('beard', null);
  const shape = spec.face.beard.shape;
  if (shape === 'none') return group;

  const hairMat = mat(spec.hair.color);
  // Moustache : fine bande au-dessus de la bouche (ordre yeux > nez > moustache > bouche).
  const stache = box(0.18, 0.035, 0.04, hairMat);
  stache.position.set(0, -0.085, FACE_Z + 0.005);
  group.add(stache);

  if (shape === 'full') {
    const chin = box(0.26, 0.14, 0.06, hairMat);
    chin.position.set(0, -0.26, FACE_Z - 0.02);
    const jaw = box(0.3, 0.1, 0.12, hairMat);
    jaw.position.set(0, -0.19, 0.3);
    const back = box(0.28, 0.12, 0.2, hairMat);
    back.position.set(0, -0.26, 0);
    group.add(chin, jaw, back);
  } else {
    // Stubble : fine couche sombre sur le menton et la mâchoire.
    const patch = box(0.24, 0.1, 0.04, hairMat);
    patch.position.set(0, -0.25, FACE_Z - 0.01);
    group.add(patch);
  }
  return group;
}

// --- cheveux ------------------------------------------------------------------------------

/**
 * Cheveux : groupe 'hair'. Styles : bald, short, medium, long, braid, mohawk, bun.
 * Bonnet rigide + mèches selon le style ; la couleur vient de spec.hair.color.
 */
export function makeHair(spec) {
  const group = pivot('hair', null);
  const style = spec.hair.style;
  if (style === 'bald') return group;

  const hairMat = mat(spec.hair.color);
  const cap = box(1.06, 0.3, 1.0, hairMat);
  cap.position.y = 0.55;

  const add = (...objs) => objs.forEach((o) => group.add(o));

  switch (style) {
    case 'short':
      add(cap);
      break;
    case 'medium':
      add(cap, box(1.08, 0.35, 0.25, hairMat).translateY(0.25).translateZ(-0.42));
      break;
    case 'long':
      add(cap, box(1.08, 0.9, 0.28, hairMat).translateY(0.1).translateZ(-0.45),
        box(0.12, 0.7, 0.3, hairMat).translateX(0.52).translateY(0.15),
        box(0.12, 0.7, 0.3, hairMat).translateX(-0.52).translateY(0.15));
      break;
    case 'braid': {
      // Cheveux longs + tresse (pile de cubes) sur le côté droit.
      add(cap, box(1.08, 0.5, 0.25, hairMat).translateY(0.3).translateZ(-0.42));
      for (let i = 0; i < 4; i++) {
        const seg = box(0.1, 0.12, 0.1, hairMat);
        seg.position.set(0.55, 0.3 - i * 0.14, -0.1 - i * 0.05);
        group.add(seg);
      }
      break;
    }
    case 'mohawk': {
      // Crête haute et étroite, côtés rasés.
      const crest = box(0.16, 0.55, 1.0, hairMat);
      crest.position.y = 0.72;
      add(crest);
      break;
    }
    case 'bun':
      // Chignon : cap + sphère aplatie à l'arrière.
      add(cap);
      const bun = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16, 0), hairMat);
      bun.position.set(0, 0.55, -0.55);
      bun.castShadow = true;
      group.add(bun);
      break;
    default:
      add(cap);
  }
  return group;
}

// --- assemblage ---------------------------------------------------------------------------

/**
 * Construit tout le visage et le rattache au pivot 'head' de l'avatar.
 * Retourne le groupe 'face' (vide de pièces si tout est 'none').
 */
export function buildFace(head, spec, headSize = 0.24) {
  // Le groupe est exprimé en fractions de S : on le scale d'un headSize et on
  // l'aligne verticalement sur le centre du mesh de tête.
  const face = pivot('face', head, 0, headSize * 0.1, 0);
  face.scale.setScalar(headSize);
  face.add(makeEyes(spec), makeEyebrows(spec), makeNose(spec),
    makeMouth(spec), makeEars(spec), makeBeard(spec), makeHair(spec));
  return face;
}
