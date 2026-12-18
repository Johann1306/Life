import * as THREE from 'three';
import { buildFace } from './parts.js';

function mat(color) {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    flatShading: true,
    roughness: 0.9,
    metalness: 0.0
  });
}

function box(w, h, d, material) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.castShadow = true;
  return m;
}

function cyl(rTop, rBottom, h, seg, material) {
  const m = new THREE.Mesh(
    new THREE.CylinderGeometry(rTop, rBottom, h, Math.max(3, seg | 0)),
    material
  );
  m.castShadow = true;
  return m;
}

function pivot(name, parent, x, y, z) {
  const o = new THREE.Object3D();
  o.name = name;
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}

export function buildAvatar(spec) {
  const b = spec.body;
  const H = b.height;
  const B = b.build;
  const P = b.proportions;
  const C = b.colors;

  const skinMat = mat(C.skin);
  const primaryMat = mat(C.outfitPrimary);
  const secondaryMat = mat(C.outfitSecondary);

  const root = new THREE.Group();
  root.name = 'root';
  root.userData.spec = spec;

  // Base metrics (meters, avatar ~1.8m at height=1).
  const legLen = 0.85 * H * P.legs;
  const torsoH = 0.6 * H * P.torso;
  const headSize = 0.24 * H * P.head;
  const limbW = 0.09 * B;
  const armLen = 0.32 * H * P.arms;

  const hips = pivot('hips', root, 0, legLen, 0);

  // Legs: hip pivot -> thigh -> knee pivot -> shin -> foot.
  for (const side of ['L', 'R']) {
    const sx = side === 'L' ? 1 : -1;
    const hipP = pivot('leg' + side, hips, sx * 0.11 * B, 0, 0);
    const thigh = box(limbW, legLen * 0.5, limbW, primaryMat);
    thigh.position.y = -legLen * 0.25;
    hipP.add(thigh);

    const kneeP = pivot('knee' + side, hipP, 0, -legLen * 0.5, 0);
    const shin = box(limbW * 0.9, legLen * 0.5, limbW * 0.9, secondaryMat);
    shin.position.y = -legLen * 0.25;
    kneeP.add(shin);

    const foot = box(limbW * 1.1, 0.07 * H, limbW * 1.8, primaryMat);
    foot.position.set(0, -legLen * 0.5 + 0.035 * H, 0.04 * H);
    kneeP.add(foot);
  }

  // Spine / chest.
  const spine = pivot('spine', hips, 0, 0, 0);
  const chest = pivot('chest', spine, 0, torsoH * 0.35, 0);
  const torsoMesh = box(0.34 * B, torsoH, 0.2 * B, primaryMat);
  torsoMesh.position.y = torsoH * 0.15;
  chest.add(torsoMesh);

  // Belt accent.
  const belt = box(0.36 * B, 0.06 * H, 0.22 * B, secondaryMat);
  belt.position.y = -torsoH * 0.3;
  chest.add(belt);

  // Head.
  // P3.4b : base du mesh de tête (pivot + headSize*0.1 - headSize*0.5) posée
  // pile sur le haut du torse (torsoH*0.65) pour éviter que la tête enfonce.
  const head = pivot('head', chest, 0, torsoH * 0.65 + headSize * 0.4, 0);
  const headMesh = box(headSize, headSize, headSize * 0.95, skinMat);
  headMesh.position.y = headSize * 0.1;
  head.add(headMesh);

  // P3 : visage complet (yeux, sourcils, nez, bouche, oreilles, barbe, cheveux)
  // fabriqué par parts.js et rattaché au pivot head.
  buildFace(head, spec, headSize);

  // Arms: shoulder pivot -> upper arm -> elbow pivot -> forearm + hand.
  for (const side of ['L', 'R']) {
    const sx = side === 'L' ? 1 : -1;
    const shP = pivot('shoulder' + side, chest, sx * (0.17 * B + limbW * 0.5), torsoH * 0.65, 0);
    const upper = box(limbW, armLen, limbW, primaryMat);
    upper.position.y = -armLen * 0.5;
    shP.add(upper);

    const elP = pivot('elbow' + side, shP, 0, -armLen, 0);
    const fore = box(limbW * 0.9, armLen * 0.9, limbW * 0.9, skinMat);
    fore.position.y = -armLen * 0.45;
    elP.add(fore);

    const hand = box(limbW * 1.1, limbW * 1.1, limbW * 1.1, skinMat);
    hand.position.y = -armLen * 0.95;
    elP.add(hand);
  }

  // Stand on y=0: hips already at legLen; root at 0 puts feet at ground.
  root.position.y = 0;

  return root;
}