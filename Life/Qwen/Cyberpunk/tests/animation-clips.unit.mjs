/**
 * Test unitaire du système de clips V2.2 (src/animation/{Poses,MoveClips}.ts,
 * src/effects/Trail.ts, src/core/Math.ts#springOvershoot).
 * Compile les modules TS en strict vers un dossier temporaire, les importe dans
 * Node, puis valide : 10 moves × 3 poses clés obligatoires (+ settle), silhouettes
 * distinctes, windup enroulé (extrémités racornies), overshoot spring (pic > 1,
 * retour exact à 1), sampling des clips (windup → strike snap → recover → idle),
 * cycle de marche 4 poses + bob, traînées (rapide = trace, lent = efface).
 * Zéro framework : `node tests/animation-clips.unit.mjs`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');
const out = mkdtempSync(join(tmpdir(), 'anim-clips-unit-'));

let failures = 0;
const check = (name, cond, detail = '') => {
  if (cond) {
    console.log(`  OK   ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  };
};

// 1) Compilation strict (options du projet).
const tscBin = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
try {
  execFileSync(process.execPath, [
    tscBin,
    '--strict', '--target', 'ES2022', '--module', 'CommonJS',
    '--moduleResolution', 'Node10', '--noUncheckedIndexedAccess',
    '--exactOptionalPropertyTypes', '--noUnusedLocals', '--noUnusedParameters',
    '--outDir', out,
    join(src, 'animation', 'MoveClips.ts'), join(src, 'effects', 'Trail.ts'),
  ], { stdio: 'pipe' });
  console.log('  OK   tsc --strict compile MoveClips.ts + Trail.ts');
} catch (e) {
  failures++;
  console.error('  FAIL tsc --strict compile MoveClips.ts + Trail.ts\n' + String(e.stderr ?? e));
}

writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');
const { MOVE_CLIPS, LOCOMOTION_CLIPS } = await import(
  pathToFileURL(join(out, 'animation', 'MoveClips.js')).href
);
const { MOVE_KEY_POSES, walkCyclePoses, guardPose, hitstunPose, knockdownPose, koPose } = await import(
  pathToFileURL(join(out, 'animation', 'Poses.js')).href
);
const { sampleClip } = await import(pathToFileURL(join(out, 'animation', 'Clip.js')).href);
const { springOvershoot } = await import(pathToFileURL(join(out, 'core', 'Math.js')).href);
const { SKELETON, ANIMATION, MOVE_CLIP_FRAMES } = await import(
  pathToFileURL(join(out, 'config', 'GameConfig.js')).href
);
const { Trail } = await import(pathToFileURL(join(out, 'effects', 'Trail.js')).href);

const JOINTS = SKELETON.jointIds;
const KEYS = Object.keys(MOVE_KEY_POSES);
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

// --- 2. Les 10 moves existent avec 3 poses clés obligatoires ---------------------
{
  const expected = ['jab', 'cross', 'uppercut', 'sweep', 'highKick', 'roundhouse',
    'dashAttack', 'jumpAttack', 'projectile', 'rushSuper'];
  check('10 moves distincts', expected.every((k) => MOVE_KEY_POSES[k] !== undefined), KEYS.join());
  check('chaque move : windup/strike/recover/settle présents',
    expected.every((k) => {
      const p = MOVE_KEY_POSES[k];
      return p && p.windup && p.strike && p.recover && p.settle;
    }));
  check('chaque move : 3 poses clés différentes entre elles',
    expected.every((k) => {
      const { windup, strike, recover } = MOVE_KEY_POSES[k];
      const sig = (p) => JOINTS.map((id) => `${p[id].x.toFixed(2)},${p[id].y.toFixed(2)}`).join('|');
      return sig(windup) !== sig(strike) && sig(strike) !== sig(recover) && sig(windup) !== sig(recover);
    }));
  // Silhouettes globalement distinctes d'un move à l'autre (pas de copier-coller).
  const sigs = new Set(expected.map((k) => {
    const p = MOVE_KEY_POSES[k].strike;
    return JOINTS.map((id) => `${Math.round(p[id].x)},${Math.round(p[id].y)}`).join('|');
  }));
  check('10 silhouettes de strike distinctes', sigs.size === 10, `${sigs.size}/10`);
}

// --- 3. Windup = anticipation exagérée (corps enroulé) --------------------------
{
  // Le windup racornit les extrémités : mains/pieds plus proches de leur
  // articulation parent que dans la pose tendue, et buste replié en arrière.
  const pairs = [['handL', 'elbowL'], ['handR', 'elbowR'], ['footL', 'kneeL'], ['footR', 'kneeR']];
  const contracted = KEYS.every((k) => {
    const { windup, strike } = MOVE_KEY_POSES[k];
    return pairs.every(([tip, parent]) => dist(windup[tip], windup[parent]) <= dist(strike[tip], strike[parent]) + 1);
  });
  check('windup : extrémités racornies vers les coudes/genoux', contracted);
  const leansBack = KEYS.every((k) => {
    const { windup, strike } = MOVE_KEY_POSES[k];
    return windup.head.x <= strike.head.x + 1e-6;
  });
  check('windup : tête jamais devant la pose tendue (repli)', leansBack);
  const squashed = KEYS.every((k) => {
    const w = MOVE_KEY_POSES[k].windup.squash;
    return w !== undefined && w.x < 1 && w.y > 1;
  });
  check('windup : squash horizontal compressé / vertical étiré', squashed);
}

// --- 4. Strike : extension maximale (overshoot de pose) --------------------------
{
  // Un coup de poing tendu dépasse la longueur réelle du bras (26 + 26 px).
  const armPx = SKELETON.upperArmLength + SKELETON.foreArmLength;
  const extended = ['jab', 'cross', 'uppercut', 'projectile', 'rushSuper'].every((k) => {
    const p = MOVE_KEY_POSES[k].strike;
    const d = Math.max(dist(p.handR, p.shoulderR), dist(p.handL, p.shoulderL));
    return d >= armPx * 0.99;
  });
  check('strikes de poing : bras tendus à pleine extension', extended);
  const kickExtended = ['sweep', 'highKick', 'roundhouse'].every((k) => {
    const p = MOVE_KEY_POSES[k].strike;
    return Math.max(dist(p.footR, p.hipR), dist(p.footL, p.hipL)) >=
      (SKELETON.thighLength + SKELETON.shinLength) * 0.6;
  });
  check('strikes de pied : jambe tendue', kickExtended);
}

// --- 5. springOvershoot : pic > 1, retour exact à 1 -----------------------------
{
  const peak = 0.3;
  const tail = 0.2;
  check('springOvershoot : 0 en t=0, 1 en t=1',
    near(springOvershoot(0, 0.15, peak, tail), 0) && near(springOvershoot(1, 0.15, peak, tail), 1));
  check('springOvershoot : pic ≈ 1 + overshoot au-delà de 1',
    springOvershoot(peak, 0.15, peak, tail) > 1.1 && springOvershoot(peak, 0.15, peak, tail) < 1.2);
  let monotone = true;
  let prev = -1;
  for (let i = 0; i <= 100; i++) {
    const v = springOvershoot(i / 100, 0.15, peak, tail);
    if (v > prev + 1e-9 && i / 100 > peak) monotone = false;
    prev = v;
  }
  check('springOvershoot : retombe après le pic', monotone);
}

// --- 6. Sampling des clips de move --------------------------------------------
{
  for (const key of KEYS) {
    const set = MOVE_CLIPS[key];
    const poses = MOVE_KEY_POSES[key];
    const frames = MOVE_CLIP_FRAMES[key];
    const total = frames.windup + frames.strike + frames.recovery;
    check(`clip ${key} : durée = frames/60`, near(set.durationSec, total / 60, 1e-9),
      `${set.durationSec} vs ${total / 60}`);
    check(`clip ${key} : keyframes triées, 0 → 1`,
      set.clip.keyframes.length >= 3
        && set.clip.keyframes[0].time === 0
        && set.clip.keyframes[set.clip.keyframes.length - 1].time === 1
        && set.clip.keyframes.every((kf, i, a) => i === 0 || kf.time >= a[i - 1].time));
    const at0 = sampleClip(set.clip, 0);
    check(`clip ${key} : t=0 → windup`, near(at0.handR.x, poses.windup.handR.x)
      && near(at0.handR.y, poses.windup.handR.y));
    const atEnd = sampleClip(set.clip, 1);
    check(`clip ${key} : t=1 → settle (garde idle)`, near(atEnd.handR.x, poses.settle.handR.x)
      && near(atEnd.handR.y, poses.settle.handR.y));
    // Snap : dans le segment windup → strike, la pose dépasse la cible de ~oversootAmount.
    const impact = frames.windup / total;
    let overshoot = 0;
    for (let i = 0; i <= 60; i++) {
      const s = sampleClip(set.clip, (impact * i) / 60);
      overshoot = Math.max(overshoot,
        Math.abs(s.handR.x - poses.windup.handR.x) / Math.abs(poses.strike.handR.x - poses.windup.handR.x || 1),
        Math.abs(s.handR.y - poses.windup.handR.y) / Math.abs(poses.strike.handR.y - poses.windup.handR.y || 1));
    }
    check(`clip ${key} : overshoot > 100 % de l'amplitude à l'impact`, overshoot > 1.05,
      `ratio=${overshoot.toFixed(3)}`);
  }
}

// --- 7. Locomotion : idle, marche 4 poses, saut, réactions ----------------------
{
  check('LOCOMOTION_CLIPS : 7 états', Object.keys(LOCOMOTION_CLIPS).length === 7);
  const idle = LOCOMOTION_CLIPS.idle;
  check('idle : clip bouclant (3 keyframes, 0 → 1)',
    idle.clip.keyframes.length === 3 && idle.clip.keyframes[2].time === 1);
  check('idle : easing non linéaire (pas une droite)',
    idle.clip.keyframes[0].easing(0.25) !== 0.25);

  const walk = walkCyclePoses();
  check('marche : 4 poses', walk.length === 4);
  const sig = (p) => JOINTS.map((id) => `${p[id].x.toFixed(1)},${p[id].y.toFixed(1)}`).join('|');
  check('marche : 4 poses distinctes', new Set(walk.map(sig)).size === 4);
  // Bob du bassin : le hip descend aux contacts, monte au passing.
  const hipY = walk.map((p) => p.hip.y);
  check('marche : bob du bassin (alternance haute/basse)',
    Math.max(...hipY) > Math.min(...hipY));

  check('saut : pieds relevés (pose aérienne)', (() => {
    const p = LOCOMOTION_CLIPS.jump.clip.keyframes[1].pose;
    return p.footL.y < SKELETON.defaultPose.footL.y;
  })());
  check('hitstun : tête rejetée en arrière', hitstunPose(1).head.x < SKELETON.defaultPose.head.x);
  check('knockdown : corps tourné (tête déplacée perpendiculairement)',
    Math.abs(knockdownPose(Math.PI / 2).head.y - SKELETON.defaultPose.head.y) > 1e-6);
  check('ko : pose différente de l\'idle', sig(koPose()) !== sig(SKELETON.defaultPose));
  check('ko : clip avec rebond (≥ 4 keyframes)', LOCOMOTION_CLIPS.ko.clip.keyframes.length >= 4);
  check('garde : haute au-dessus de la basse (mains)',
    guardPose(true).handL.y < guardPose(false).handL.y);
}

// --- 8. Trail : membres rapides tracés, membres lents effacés -------------------
{
  const trail = new Trail(3, 2.5);
  const pose = JSON.parse(JSON.stringify(SKELETON.defaultPose));
  trail.push(pose);
  check('trail : vide tant que tout est lent', trail.isEmpty);
  // Déplace la main droite de 300 unités logiques par frame (≈ 3.3 px écran > seuil).
  for (let i = 0; i < 5; i++) {
    pose.handR = { x: pose.handR.x + 300, y: pose.handR.y };
    trail.push(pose);
  }
  check('trail : alimentée par un membre rapide', !trail.isEmpty);

  /** ctx simulé minimal enregistrant les propriétés de style. */
  const styles = [];
  const ctx = {
    calls: [],
    beginPath() {}, moveTo() {}, lineTo() {}, arc() {}, stroke() {},
    set globalCompositeOperation(v) { styles.push(['gco', v]); },
    get globalCompositeOperation() { return 'source-over'; },
    set strokeStyle(v) { styles.push(['strokeStyle', v]); },
    set lineWidth(v) {}, set lineCap(v) {}, set lineJoin(v) {},
    globalAlpha: 1,
  };
  trail.render(ctx, { color: '#00ffff', lineWidth: 2, scale: 1, origin: { x: 0, y: 0 } });
  check('trail : composite additif', styles.some(([k, v]) => k === 'gco' && v === 'lighter'));
  check('trail : rend sans erreur', true);

  // Articulation lente → la traînée s'efface.
  for (let i = 0; i < 4; i++) trail.push(pose);
  check('trail : effacée quand le membre ralentit', trail.isEmpty);
  trail.clear();
  check('trail : clear() idempotent', trail.isEmpty);
}

rmSync(out, { recursive: true, force: true });

console.log(failures === 0 ? '\nANIMATION-CLIPS UNIT: PASS' : `\nANIMATION-CLIPS UNIT: FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);