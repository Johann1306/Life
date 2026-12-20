/**
 * Test unitaire de src/animation/Pose.ts + Clip.ts (T-008).
 * Compile les modules TS en strict vers un dossier temporaire, les importe dans
 * Node, puis valide : compilation strict, fraîcheur de idlePose, bras levé
 * (symétrie, jambes inchangées), échantillonnage de clip (extrémités, milieu,
 * easing du keyframe gauche, clamp, out en place).
 * Zéro framework : `node tests/pose-clip.unit.mjs`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');
const out = mkdtempSync(join(tmpdir(), 'pose-clip-unit-'));

let failures = 0;
const check = (name, cond, detail = '') => {
  if (cond) {
    console.log(`  OK   ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  };
};

// 1) Compilation strict (options du projet) de Pose.ts + Clip.ts.
const tscBin = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
try {
  execFileSync(process.execPath, [
    tscBin,
    '--strict', '--target', 'ES2022', '--module', 'CommonJS',
    '--moduleResolution', 'Node10', '--outDir', out,
    join(src, 'animation', 'Pose.ts'), join(src, 'animation', 'Clip.ts'),
  ], { stdio: 'pipe' });
  console.log('  OK   tsc --strict compile Pose.ts + Clip.ts');
} catch (e) {
  failures++;
  console.error('  FAIL tsc --strict compile Pose.ts + Clip.ts\n' + String(e.stderr ?? e));
}

writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');
const { idlePose, armRaisedPose, clonePose } = await import(
  pathToFileURL(join(out, 'animation', 'Pose.js')).href
);
const { sampleClip } = await import(
  pathToFileURL(join(out, 'animation', 'Clip.js')).href
);
const { easeInQuad, easeInOutQuad } = await import(
  pathToFileURL(join(out, 'core', 'Math.js')).href
);

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const samePose = (a, b) => Object.keys(a).length === Object.keys(b).length
  && Object.keys(a).every((k) => near(a[k].x, b[k].x) && near(a[k].y, b[k].y));
const LEGS = ['hipL', 'hipR', 'kneeL', 'kneeR', 'footL', 'footR'];

// --- 2. idlePose : pose fraîche à chaque appel --------------------------------
{
  const a = idlePose();
  const b = idlePose();
  check('idlePose : 16 clés', Object.keys(a).length === 16, Object.keys(a).join());
  check('idlePose : objet frais à chaque appel', a !== b && a.handL !== b.handL);
  a.handL.x = 99;
  check('idlePose : muter n\'affecte pas les appels suivants', idlePose().handL.x !== 99);
  check('clonePose : copie fraîche, valeurs égales',
    (() => { const c = clonePose(a); return c !== a && c.handL !== a.handL && samePose(c, a); })());
}

// --- 3. armRaisedPose : bras levés, jambes identiques, symétrie L/R -------------
{
  const idle = idlePose();
  const raised = armRaisedPose();
  check('armRaisedPose : bras différents de l\'idle',
    raised.elbowL.y !== idle.elbowL.y && raised.handL.y !== idle.handL.y);
  check('armRaisedPose : jambes identiques à l\'idle',
    LEGS.every((id) => near(raised[id].x, idle[id].x) && near(raised[id].y, idle[id].y)));
  check('armRaisedPose : coudes/mains levés (y < idle)',
    raised.elbowL.y < idle.elbowL.y && raised.handL.y < idle.handL.y
      && raised.elbowR.y < idle.elbowR.y && raised.handR.y < idle.handR.y);
  check('armRaisedPose : symétrie L/R (x opposés, y égaux)',
    ['elbowL', 'handL'].every((l) => near(raised[l].x, -raised[l.replace(/L$/, 'R')].x)
      && near(raised[l].y, raised[l.replace(/L$/, 'R')].y)));
  check('armRaisedPose : hip à l\'origine', near(raised.hip.x, 0) && near(raised.hip.y, 0));
}

// --- 4. sampleClip : 2 keyframes idle → bras levé, easeInOutQuad ----------------
{
  const A = idlePose();
  const B = armRaisedPose();
  const clip = { keyframes: [
    { time: 0, pose: A, easing: easeInOutQuad },
    { time: 1, pose: B, easing: easeInOutQuad },
  ] };

  const at0 = sampleClip(clip, 0);
  check('t=0 → pose A', samePose(at0, A));
  const at1 = sampleClip(clip, 1);
  check('t=1 → pose B', samePose(at1, B));

  const mid = sampleClip(clip, 0.5);
  // easeInOutQuad(0.5) = 0.5 → milieu exact de handL.
  const expX = (A.handL.x + B.handL.x) / 2;
  const expY = (A.handL.y + B.handL.y) / 2;
  check('t=0.5 → handL au milieu exact', near(mid.handL.x, expX) && near(mid.handL.y, expY),
    `handL=${mid.handL.x},${mid.handL.y} attendu=${expX},${expY}`);
  check('t=0.5 → toutes les articulations au milieu',
    Object.keys(A).every((k) => near(mid[k].x, (A[k].x + B[k].x) / 2)
      && near(mid[k].y, (A[k].y + B[k].y) / 2)));
  check('sampleClip : poses des keyframes non mutées',
    samePose(A, idlePose()) && samePose(B, armRaisedPose()));

  // Clamp.
  check('t=-1 clampé → pose A', samePose(sampleClip(clip, -1), A));
  check('t=2 clampé → pose B', samePose(sampleClip(clip, 2), B));

  // out fourni : muté en place, identité conservée.
  const target = idlePose();
  const ref = target.handL;
  const ret = sampleClip(clip, 1, target);
  check('out fourni : identité conservée', ret === target);
  check('out fourni : muté en place (même objet d\'articulation)', target.handL === ref);
  check('out fourni : contient B', samePose(target, B));
}

// --- 5. Easing du keyframe gauche (3 keyframes, easeInQuad) --------------------
{
  const A = idlePose();
  const B = armRaisedPose();
  // 3 keyframes : A → B (easeInQuad, 0..0.5) puis B → A (linéaire, 0.5..1).
  const linear = (t) => t;
  const clip = { keyframes: [
    { time: 0, pose: A, easing: easeInQuad },
    { time: 0.5, pose: B, easing: linear },
    { time: 1, pose: A, easing: linear },
  ] };
  // u = 0.5 dans le premier segment → easeInQuad(0.5) = 0.25.
  const p = sampleClip(clip, 0.25);
  const expX = A.handL.x + (B.handL.x - A.handL.x) * 0.25;
  const expY = A.handL.y + (B.handL.y - A.handL.y) * 0.25;
  check('easeInQuad : u=0.5 → 0.25 (handL)', near(p.handL.x, expX) && near(p.handL.y, expY),
    `handL=${p.handL.x},${p.handL.y} attendu=${expX},${expY}`);
  check('easeInQuad : toutes les articulations interpolées à 0.25',
    Object.keys(A).every((k) => near(p[k].x, A[k].x + (B[k].x - A[k].x) * 0.25)
      && near(p[k].y, A[k].y + (B[k].y - A[k].y) * 0.25)));
  check('easeInQuad : t=0.5 → pose B exactement', samePose(sampleClip(clip, 0.5), B));
}

rmSync(out, { recursive: true, force: true });

console.log(failures === 0 ? '\nPOSE-CLIP UNIT: PASS' : `\nPOSE-CLIP UNIT: FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
