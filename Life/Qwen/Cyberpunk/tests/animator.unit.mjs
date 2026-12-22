/**
 * Test unitaire de src/animation/Animator.ts (T-009).
 * Compile les modules TS en strict vers un dossier temporaire, les importe dans
 * Node, puis valide : compilation strict, lecture de clip (pose ≈ sampleClip
 * après blend), blend intermédiaire (lerp pondéré easeInOutQuad), transitions
 * 3/8 frames (ANIMATION), boucle (wrap), non-boucle (finished, pose figée),
 * respiration (amplitude/période), erreurs (speed/duration <= 0), speed x2,
 * identité stable de currentPose().
 * Zéro framework : `node tests/animator.unit.mjs`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');
const out = mkdtempSync(join(tmpdir(), 'animator-unit-'));

let failures = 0;
const check = (name, cond, detail = '') => {
  if (cond) {
    console.log(`  OK   ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  };
};

// 1) Compilation strict (options du projet) de Animator.ts + dépendances.
const tscBin = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
try {
  execFileSync(process.execPath, [
    tscBin,
    '--strict', '--target', 'ES2022', '--module', 'CommonJS',
    '--moduleResolution', 'Node10',
    '--noUnusedLocals', '--noUnusedParameters', '--noUncheckedIndexedAccess',
    '--exactOptionalPropertyTypes', '--isolatedModules',
    '--outDir', out,
    join(src, 'animation', 'Animator.ts'),
  ], { stdio: 'pipe' });
  console.log('  OK   tsc --strict compile Animator.ts');
} catch (e) {
  failures++;
  console.error('  FAIL tsc --strict compile Animator.ts\n' + String(e.stderr ?? e));
}

writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');
const { Animator } = await import(pathToFileURL(join(out, 'animation', 'Animator.js')).href);
const { idlePose, armRaisedPose } = await import(
  pathToFileURL(join(out, 'animation', 'Pose.js')).href
);
const { sampleClip } = await import(pathToFileURL(join(out, 'animation', 'Clip.js')).href);
const { easeInOutQuad } = await import(pathToFileURL(join(out, 'core', 'Math.js')).href);
const { ANIMATION, TIMING } = await import(
  pathToFileURL(join(out, 'config', 'GameConfig.js')).href
);

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const samePose = (a, b) => Object.keys(a).length === Object.keys(b).length
  && Object.keys(a).every((k) => near(a[k].x, b[k].x) && near(a[k].y, b[k].y));
const constClip = (pose) => {
  const p = pose;
  return { keyframes: [{ time: 0, pose: p, easing: easeInOutQuad }, { time: 1, pose: p, easing: easeInOutQuad }] };
};
const rampClip = (a, b) => ({ keyframes: [
  { time: 0, pose: a, easing: easeInOutQuad },
  { time: 1, pose: b, easing: easeInOutQuad },
] });
const DT = TIMING.fixedDt;
const step = (anim, n) => { for (let i = 0; i < n; i++) anim.update(DT); };

// --- 2. play + update → pose ≈ sampleClip(clip, t) après blend ------------------
{
  const A = idlePose();
  const B = armRaisedPose();
  const clip = rampClip(A, B);
  const anim = new Animator();
  anim.play(clip, 1, false, 1); // blend par défaut = 3 frames
  step(anim, ANIMATION.defaultBlendFrames);
  const t = (ANIMATION.defaultBlendFrames * 1) / (1 * TIMING.fixedStepHz);
  const expected = sampleClip(clip, t);
  // Respiration absente de sampleClip : comparer uniquement handL (non respirant).
  check('play+update : handL ≈ sampleClip(clip, t)',
    near(anim.currentPose().handL.y, expected.handL.y, 1e-6),
    `handL.y=${anim.currentPose().handL.y} attendu=${expected.handL.y}`);
  check('play+update : isPlaying true, finished false', anim.isPlaying && !anim.finished);
}

// --- 3. Blend intermédiaire = lerp pondéré (easeInOutQuad) ----------------------
{
  const A = idlePose();
  const B = armRaisedPose();
  const N = ANIMATION.defaultBlendFrames; // 3
  const anim = new Animator();
  anim.play(constClip(B), 1, false, 1);
  anim.update(DT); // 1 frame écoulée → w = easeInOutQuad(1/3)
  const w = easeInOutQuad(1 / N);
  const expY = A.handL.y + (B.handL.y - A.handL.y) * w;
  check('blend : 1 frame → handL = lerp(idle, cible, easeInOutQuad(1/N))',
    near(anim.currentPose().handL.y, expY, 1e-6),
    `handL.y=${anim.currentPose().handL.y} attendu=${expY}`);
  anim.update(DT); // 2 frames → w = easeInOutQuad(2/3)
  const w2 = easeInOutQuad(2 / N);
  const expY2 = A.handL.y + (B.handL.y - A.handL.y) * w2;
  check('blend : 2 frames → w = easeInOutQuad(2/N)',
    near(anim.currentPose().handL.y, expY2, 1e-6));
}

// --- 4. transitionToAttack = 3 frames, transitionToIdle = 8 frames -------------
{
  check('ANIMATION.transitionToAttack = 3', ANIMATION.transitionToAttack === 3);
  check('ANIMATION.transitionToIdle = 8', ANIMATION.transitionToIdle === 8);
  const A = idlePose();
  const B = armRaisedPose();
  const anim = new Animator();
  anim.playBlend(constClip(B), 1, false, 1, ANIMATION.transitionToAttack);
  anim.update(DT);
  anim.update(DT);
  const before = anim.currentPose();
  check('attaque : 2 frames → blend pas terminé (handL ≠ cible)',
    !near(before.handL.y, B.handL.y, 1e-6));
  anim.update(DT); // 3e frame → w = 1
  check('attaque : 3 frames → cible atteinte (handL)',
    near(anim.currentPose().handL.y, B.handL.y, 1e-6));

  const C = armRaisedPose();
  const anim2 = new Animator();
  anim2.playBlend(constClip(C), 1, false, 1, ANIMATION.transitionToIdle);
  step(anim2, ANIMATION.transitionToIdle - 1);
  check('idle : 7 frames → blend pas terminé',
    !near(anim2.currentPose().handL.y, C.handL.y, 1e-6));
  anim2.update(DT);
  check('idle : 8 frames → cible atteinte (handL)',
    near(anim2.currentPose().handL.y, C.handL.y, 1e-6));

  // frames <= 0 → pas de blend (pose instantanée).
  const anim3 = new Animator();
  anim3.playBlend(constClip(B), 1, false, 1, 0);
  anim3.update(DT);
  check('blend 0 frame → pose instantanée', near(anim3.currentPose().handL.y, B.handL.y, 1e-6));
}

// --- 5. Boucle : wrap (pose après 2 périodes = pose initiale) -------------------
{
  const A = idlePose();
  const B = armRaisedPose();
  const clip = { keyframes: [
    { time: 0, pose: A, easing: easeInOutQuad },
    { time: 0.5, pose: B, easing: easeInOutQuad },
    { time: 1, pose: A, easing: easeInOutQuad },
  ] };
  const anim = new Animator();
  anim.play(clip, 1, true, 1); // durée 1s → période = 60 frames
  step(anim, TIMING.fixedStepHz); // 1 période → t = 1 → wrap 0 → pose A
  check('boucle : après 1 période, pose = t=0 (handL)',
    near(anim.currentPose().handL.y, A.handL.y, 1e-6));
  step(anim, TIMING.fixedStepHz); // 2 périodes
  check('boucle : après 2 périodes, pose = pose initiale (handL)',
    near(anim.currentPose().handL.y, A.handL.y, 1e-6));
  check('boucle : jamais finished', !anim.finished && anim.isPlaying);
}

// --- 6. Non-boucle → finished true, pose figée --------------------------------
{
  const A = idlePose();
  const B = armRaisedPose();
  const clip = rampClip(A, B);
  const anim = new Animator();
  anim.play(clip, 1, false, 1);
  step(anim, 30); // t = 0.5
  check('non-boucle : mi-clip pas finished', !anim.finished);
  step(anim, 60); // t >= 1
  check('non-boucle : finished = true', anim.finished);
  check('non-boucle : isPlaying = false', !anim.isPlaying);
  const y = anim.currentPose().handL.y;
  step(anim, 60);
  check('non-boucle : pose figée après fin (handL)',
    near(anim.currentPose().handL.y, y, 1e-6));
}

// --- 7. Respiration : amplitude et période ------------------------------------
{
  const anim = new Animator();
  const base = anim.currentPose().head.y;
  const amp = ANIMATION.breathAmplitude;
  const periodFrames = TIMING.fixedStepHz / ANIMATION.breathPeriodHz; // 150 frames
  let maxY = -Infinity;
  let minY = Infinity;
  const ys = [];
  for (let i = 0; i <= 2 * periodFrames; i++) {
    ys.push(anim.currentPose().head.y);
    maxY = Math.max(maxY, anim.currentPose().head.y);
    minY = Math.min(minY, anim.currentPose().head.y);
    anim.update(DT);
  }
  check('respiration : amplitude ≈ breathAmplitude',
    near(maxY - base, amp, 1e-3) && near(base - minY, amp, 1e-3),
    `max-base=${maxY - base} base-min=${base - minY}`);
  check('respiration : période correcte (y(t) = y(t + période))',
    near(ys[0], ys[Math.round(periodFrames)], 1e-9)
      && near(ys[10], ys[10 + Math.round(periodFrames)], 1e-9));
  check('respiration : uniquement head/neck/shoulders (handL non affecté)',
    near(anim.currentPose().handL.y, idlePose().handL.y, 1e-12));
}

// --- 8. Erreurs : speed <= 0, durationSec <= 0 --------------------------------
{
  const anim = new Animator();
  const clip = constClip(idlePose());
  let threw = 0;
  try { anim.play(clip, 1, false, 0); } catch { threw++; }
  try { anim.play(clip, 1, false, -1); } catch { threw++; }
  try { anim.play(clip, 0, false, 1); } catch { threw++; }
  try { anim.play(clip, -1, false, 1); } catch { threw++; }
  try { anim.playBlend(clip, 1, false, 0, 3); } catch { threw++; }
  try { anim.playBlend(clip, 0, false, 1, 3); } catch { threw++; }
  check('speed <= 0 et durationSec <= 0 → throw (6 cas)', threw === 6, `threw=${threw}`);
}

// --- 9. speed x2 double la vitesse de t ---------------------------------------
{
  const A = idlePose();
  const B = armRaisedPose();
  const clip = rampClip(A, B);
  const slow = new Animator();
  const fast = new Animator();
  slow.playBlend(clip, 1, false, 1, 0);
  fast.playBlend(clip, 1, false, 2, 0);
  step(slow, 15); // t = 15/60 = 0.25
  step(fast, 15); // t = 30/60 = 0.5
  const eSlow = sampleClip(clip, 0.25);
  const eFast = sampleClip(clip, 0.5);
  check('speed x2 : t double (handL)',
    near(fast.currentPose().handL.y, eFast.handL.y, 1e-6)
      && near(slow.currentPose().handL.y, eSlow.handL.y, 1e-6));
}

// --- 10. currentPose() : identité stable entre updates --------------------------
{
  const anim = new Animator();
  const clip = constClip(armRaisedPose());
  anim.play(clip, 1, true, 1);
  const p0 = anim.currentPose();
  const ref = p0.handL;
  anim.update(DT);
  anim.update(DT);
  const p1 = anim.currentPose();
  check('currentPose : même objet entre updates', p0 === p1 && p1.handL === ref);
  check('constructor(initial) : clone (pose appelé non mutée)', (() => {
    const init = idlePose();
    const a = new Animator(init);
    step(a, 5);
    return init.handL.y === idlePose().handL.y;
  })());
}

// --- 11. Squash/stretch : blend et neutralité --------------------------------
{
  const withSquash = (sx, sy) => { const p = idlePose(); p.squash = { x: sx, y: sy }; return p; };
  const a = withSquash(1.4, 0.6);
  const b = withSquash(0.8, 1.2);
  const anim = new Animator();
  anim.play({ keyframes: [{ time: 0, pose: a, easing: (t) => t }, { time: 1, pose: b, easing: (t) => t }] }, 1, false, 1);
  step(anim, 60);
  const sq = anim.currentPose().squash;
  check('squash : pose idle neutre (pas de clé)', idlePose().squash === undefined);
  check('squash : échantillonné depuis le clip (t = 1 → {0.8, 1.2})',
    sq !== undefined && near(sq.x, 0.8, 1e-6) && near(sq.y, 1.2, 1e-6), JSON.stringify(sq));

  // Blend entre une pose à squash et une pose neutre → neutre en fin de blend.
  const anim2 = new Animator();
  anim2.play({ keyframes: [{ time: 0, pose: a, easing: (t) => t },
    { time: 1, pose: idlePose(), easing: (t) => t }] }, 1, false, 1);
  step(anim2, 60);
  check('squash : clip neutre en arrivée → squash absent', anim2.currentPose().squash === undefined);
}

rmSync(out, { recursive: true, force: true });

console.log(failures === 0 ? '\nANIMATOR UNIT: PASS' : `\nANIMATOR UNIT: FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);