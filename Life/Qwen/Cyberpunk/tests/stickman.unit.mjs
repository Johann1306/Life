/**
 * Test unitaire de src/entities/Stickman.ts (T-011).
 * Compile le module TS en strict vers un dossier temporaire, l'importe dans
 * Node, puis valide avec un ctx simulé : pose initiale idle, changement de
 * pose après changement d'état, miroir selon le facing, ancrage des pieds sur
 * fighter.y, couleurs de la palette, les 9 états rendus sans erreur, 100
 * rendus sans erreur.
 * Zéro framework : `node tests/stickman.unit.mjs`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');
const out = mkdtempSync(join(tmpdir(), 'stickman-unit-'));
const DT = 1 / 60;

let failures = 0;
const check = (name, cond, detail = '') => {
  if (cond) {
    console.log(`  OK   ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  };
};

// 1) Compilation strict (options du projet) de Stickman.ts (+ imports).
const tscBin = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
try {
  execFileSync(process.execPath, [
    tscBin,
    '--strict', '--target', 'ES2022', '--module', 'CommonJS',
    '--moduleResolution', 'Node10', '--noUncheckedIndexedAccess',
    '--exactOptionalPropertyTypes', '--noUnusedLocals', '--noUnusedParameters',
    '--outDir', out, join(src, 'entities', 'Stickman.ts'),
  ], { stdio: 'pipe' });
  console.log('  OK   tsc --strict compile Stickman.ts');
} catch (e) {
  failures++;
  console.error('  FAIL tsc --strict compile Stickman.ts\n' + String(e.stderr ?? e));
}

writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');
const { Stickman } = await import(pathToFileURL(join(out, 'entities', 'Stickman.js')).href);
const { Fighter, NEUTRAL_INPUT } = await import(pathToFileURL(join(out, 'entities', 'Fighter.js')).href);
const { RENDER, SKELETON, PHYSICS, FIGHTER } = await import(pathToFileURL(join(out, 'config', 'GameConfig.js')).href);

const JOINT_IDS = SKELETON.jointIds;
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const input = (over = {}) => ({ ...NEUTRAL_INPUT, ...over });

/** ctx simulé enregistrant save/restore/scale/translate et les transformations. */
function makeCtx() {
  const calls = [];
  const rec = (name) => (...args) => calls.push({ name, args });
  // Transformation courante (a, d, tx) : suffisant pour prédire les x dessinés.
  let m = { a: 1, d: 1, tx: 0 };
  const stack = [];
  return {
    calls,
    save: rec('save'),
    restore: rec('restore'),
    beginPath: rec('beginPath'),
    moveTo(x, y) { calls.push({ name: 'moveTo', args: [m.tx + x * m.a, y * m.d] }); },
    lineTo(x, y) { calls.push({ name: 'lineTo', args: [m.tx + x * m.a, y * m.d] }); },
    arc(x, y, r) { calls.push({ name: 'arc', args: [m.tx + x * m.a, y * m.d, r] }); },
    stroke: rec('stroke'),
    translate(tx) { calls.push({ name: 'translate', args: [tx, 0] }); m = { ...m, tx: m.tx + tx * m.a }; },
    scale(sx, sy) { calls.push({ name: 'scale', args: [sx, sy] }); m = { a: m.a * sx, d: m.d * sy, tx: m.tx }; },
    set globalCompositeOperation(v) { calls.push({ name: 'gco', args: [v] }); },
    get globalCompositeOperation() { return 'source-over'; },
    set strokeStyle(v) { calls.push({ name: 'strokeStyle', args: [v] }); },
    set lineWidth(v) { calls.push({ name: 'lineWidth', args: [v] }); },
    set shadowColor(v) { calls.push({ name: 'shadowColor', args: [v] }); },
    set shadowBlur(v) { calls.push({ name: 'shadowBlur', args: [v] }); },
    set lineCap(v) { calls.push({ name: 'lineCap', args: [v] }); },
    set lineJoin(v) { calls.push({ name: 'lineJoin', args: [v] }); },
  };
}

/** Points dessinés (moveTo/lineTo) : chaque os = [moveTo(début), lineTo(fin)]. */
function drawnPts(ctx) {
  return ctx.calls.filter((c) => c.name === 'moveTo' || c.name === 'lineTo').map((c) => c.args);
}

const STATES = ['IDLE', 'WALK', 'CROUCH', 'JUMP', 'ATTACK', 'HITSTUN', 'BLOCKSTUN', 'RUSH', 'KO'];

// --- 2. Pose initiale : idle, ancrage des pieds sur fighter.y ------------------
{
  const f = new Fighter('p1', 480, 1);
  const s = new Stickman(f, { core: '#ff2040', glow: '#ff00ff', accent: '#ffff00' });
  const ctx = makeCtx();
  s.render(ctx);
  const feetY = ctx.calls.filter((c) => c.name === 'moveTo' || c.name === 'lineTo').map((c) => c.args[1]);
  check('rendu initial sans miroir (facing 1)', !ctx.calls.some((c) => c.name === 'scale'));
  check('save/restore équilibrés (drawSkeleton)',
    ctx.calls.filter((c) => c.name === 'save').length === 2
      && ctx.calls.filter((c) => c.name === 'restore').length === 2);
  // Convention Stickman : hip à `fighter.y - SKELETON.footDropPx`, donc les pieds de la
  // pose idle (y = footDropPx) tombent exactement sur fighter.y.
  const footY = PHYSICS.groundY;
  check('pieds ancrés sur fighter.y (hip à -footDropPx)',
    feetY.includes(footY), `groundY=${PHYSICS.groundY} attendu=${footY}`);
  check('couleurs palette (glow puis core)',
    ctx.calls.filter((c) => c.name === 'strokeStyle').map((c) => c.args[0]).join() === '#ff00ff,#ff2040');
  check('glowBlur = RENDER.glowBlur',
    ctx.calls.some((c) => c.name === 'shadowBlur' && c.args[0] === RENDER.glowBlur));
  check('lineWidth = RENDER.limbWidth',
    ctx.calls.some((c) => c.name === 'lineWidth' && c.args[0] === RENDER.limbWidth));
}

// --- 3. Miroir selon le facing ------------------------------------------------
{
  const f = new Fighter('p1', 480, 1);
  const s = new Stickman(f, { core: '#00ffff', glow: '#00ffff', accent: '#ffff00' });
  const ctx = makeCtx();
  f.facing = -1;
  s.render(ctx);
  const scales = ctx.calls.filter((c) => c.name === 'scale');
  check('facing -1 émet scale(-1, 1)',
    scales.length === 1 && scales[0].args[0] === -1 && scales[0].args[1] === 1,
    JSON.stringify(scales.map((c) => c.args)));
  const translate = ctx.calls.filter((c) => c.name === 'translate');
  check('facing -1 : translate(2*x, 0)',
    translate.length === 1 && translate[0].args[0] === 2 * 480);

  // Miroir autour de fighter.x : x dessiné = 2*x0 - x pose.
  const f2 = new Fighter('p2', 800, 1);
  const s2 = new Stickman(f2, { core: '#00ffff', glow: '#00ffff', accent: '#ffff00' });
  const cRight = makeCtx();
  s2.render(cRight);
  const cLeft = makeCtx();
  f2.facing = -1;
  s2.render(cLeft);
  check('facing 1 n\'émet pas de scale', !cRight.calls.some((c) => c.name === 'scale'));
  const rx = cRight.calls.filter((c) => c.name === 'moveTo' || c.name === 'lineTo').map((c) => c.args[0]);
  const lx = cLeft.calls.filter((c) => c.name === 'moveTo' || c.name === 'lineTo').map((c) => c.args[0]);
  check('miroir : x_gauche = 2*x0 - x_droit',
    rx.length === lx.length && rx.every((x, i) => near(lx[i], 2 * 800 - x, 1e-6)));
}

// --- 4. Pose suit l'état du Fighter ---------------------------------------------
{
  const f = new Fighter('p1', 480, 1);
  const s = new Stickman(f, { core: '#ff2040', glow: '#ff00ff', accent: '#ffff00' });
  const sig = (ctx) => ctx.calls.filter((c) => c.name === 'moveTo' || c.name === 'arc')
    .map((c) => c.args.join(',')).join('|');
  const idleCtx = makeCtx();
  s.render(idleCtx);
  const idleSig = sig(idleCtx);

  // CROUCH : la tête descend (y plus grand qu'en idle).
  f.applyInput(input({ crouch: true }));
  f.update(DT); s.update(DT);
  for (let i = 0; i < 30; i++) { f.update(DT); s.update(DT); }
  const crouchCtx = makeCtx();
  s.render(crouchCtx);
  const headY = (ctx) => ctx.calls.find((c) => c.name === 'arc').args[1];
  check('CROUCH : pose différente de l\'idle', sig(crouchCtx) !== idleSig);
  check('CROUCH : tête plus basse qu\'en idle', headY(crouchCtx) > headY(idleCtx),
    `idle=${headY(idleCtx)} crouch=${headY(crouchCtx)}`);
  // Os 11 (footL→kneeL) et 12 (footR→kneeR) : le début du tracé est le pied.
  const cPts = drawnPts(crouchCtx);
  check('CROUCH : pieds ancrés sur fighter.y',
    cPts[22][1] === PHYSICS.groundY && cPts[24][1] === PHYSICS.groundY,
    `footL=${cPts[22][1]} footR=${cPts[24][1]} groundY=${PHYSICS.groundY}`);

  // JUMP : les pieds quittent le sol.
  f.applyInput(input({}));
  f.update(DT); s.update(DT);
  f.applyInput(input({ jump: true }));
  f.update(DT); s.update(DT);
  for (let i = 0; i < 10; i++) { f.update(DT); s.update(DT); }
  check('JUMP : fighter en l\'air', !f.grounded, `state=${f.state}`);
  const jumpCtx = makeCtx();
  s.render(jumpCtx);
  const footYs = jumpCtx.calls.filter((c) => c.name === 'moveTo' || c.name === 'lineTo').map((c) => c.args[1]);
  check('JUMP : ancrage suit fighter.y (pieds au-dessus du sol)',
    Math.max(...footYs) < PHYSICS.groundY - 1);

  // ATTACK via special (front montant).
  f.applyInput(input({}));
  for (let i = 0; i < 60; i++) { f.update(DT); s.update(DT); }
  check('retour au sol → IDLE', f.state === 'IDLE', f.state);
  f.applyInput(input({ special: true }));
  f.update(DT); s.update(DT);
  check('état ATTACK', f.state === 'ATTACK');
  const atkCtx = makeCtx();
  s.render(atkCtx);
  check('ATTACK : pose différente de l\'idle', sig(atkCtx) !== idleSig);
  for (let i = 0; i < 30; i++) { f.update(DT); s.update(DT); }
  const backCtx = makeCtx();
  s.render(backCtx);
  check('retour IDLE après ATTACK : pose ≈ idle (respiration tolérée)',
    Math.abs(headY(backCtx) - headY(idleCtx)) < 0.05 * RENDER.stickmanScale,
    `idle=${headY(idleCtx)} back=${headY(backCtx)}`);

  // HITSTUN via takeHit.
  f.takeHit(10, { x: 6, y: 0 }, 12);
  f.update(DT); s.update(DT);
  check('état HITSTUN', f.state === 'HITSTUN', `state=${f.state} health=${f.health}`);
  const hitCtx = makeCtx();
  s.render(hitCtx);
  check('HITSTUN : pose différente de l\'idle', sig(hitCtx) !== idleSig);
  for (let i = 0; i < 20; i++) { f.update(DT); s.update(DT); }
  check('fin d\'hitstun → IDLE', f.state === 'IDLE', f.state);

  // Garde : BLOCKSTUN n'est jamais atteint par le Fighter → blocking.
  f.applyInput(input({ blockHigh: true }));
  f.update(DT); s.update(DT);
  check('blocking tenu', f.blocking);
  for (let i = 0; i < 10; i++) { f.update(DT); s.update(DT); }
  const guardCtx = makeCtx();
  s.render(guardCtx);
  const headArc = guardCtx.calls.find((c) => c.name === 'arc');
  const gPts = drawnPts(guardCtx);
  // Os 7 (handL→elbowL) et 8 (handR→elbowR) : mains devant la tête (avant = +x
  // quand facing 1) et à hauteur du visage.
  check('garde : mains devant la tête (x > tête, y à hauteur du visage)',
    gPts[14][0] > headArc.args[0] && gPts[16][0] > headArc.args[0]
      && Math.abs(gPts[14][1] - headArc.args[1]) < 0.4 * RENDER.stickmanScale
      && Math.abs(gPts[14][1] - headArc.args[1]) < 0.4 * RENDER.stickmanScale,
    JSON.stringify({ tete: headArc.args, handL: gPts[14], handR: gPts[16] }));
  // Clip de garde non bouclant : les mains ne bougent plus après 30 frames.
  for (let i = 0; i < 30; i++) { f.update(DT); s.update(DT); }
  const g2Ctx = makeCtx();
  s.render(g2Ctx);
  const g2 = drawnPts(g2Ctx);
  check('garde : clip non bouclant (mains figées)',
    near(g2[14][0], gPts[14][0], 1e-2) && near(g2[14][1], gPts[14][1], 1e-2)
      && near(g2[16][0], gPts[16][0], 1e-2) && near(g2[16][1], gPts[16][1], 1e-2),
    JSON.stringify({ avant: gPts[14], apres: g2[14] }));
  f.applyInput(input({}));
  f.update(DT); s.update(DT);
  check('garde relâchée → blocking false', !f.blocking);
  for (let i = 0; i < 10; i++) { f.update(DT); s.update(DT); }
  const relCtx = makeCtx();
  s.render(relCtx);
  const relPts = drawnPts(relCtx);
  // Retour au clip d'état : mainL pend au côté du corps (x < tête, y bas).
  check('garde relâchée : mains retombent en idle',
    relPts[14][0] < headArc.args[0]
      && relPts[14][1] - headArc.args[1] > 0.4 * RENDER.stickmanScale,
    JSON.stringify({ tete: headArc.args, handL: relPts[14] }));

  // KO.
  f.takeHit(FIGHTER.maxHealth, { x: 0, y: 0 }, 12);
  f.update(DT); s.update(DT);
  check('KO', f.state === 'KO', `state=${f.state} health=${f.health}`);
  const koCtx = makeCtx();
  s.render(koCtx);
  check('KO : pose différente de l\'idle', sig(koCtx) !== idleSig);
}

// --- 5. Les 9 états se rendent sans erreur ---------------------------------------
{
  for (const state of STATES) {
    let threw = null;
    try {
      const f = new Fighter('p1', 480, 1);
      const s = new Stickman(f, { core: '#ff2040', glow: '#ff00ff', accent: '#ffff00' });
      if (state === 'CROUCH') f.applyInput(input({ crouch: true }));
      if (state === 'JUMP') { f.applyInput(input({ jump: true })); }
      if (state === 'ATTACK') f.applyInput(input({ special: true }));
      if (state === 'HITSTUN' || state === 'KO') f.takeHit(state === 'KO' ? FIGHTER.maxHealth : 1, { x: 0, y: 0 }, 12);
      if (state === 'WALK') f.applyInput(input({ moveRight: true }));
      if (state === 'RUSH') f.applyInput(input({ rush: true }));
      // BLOCKSTUN n'est jamais atteint par le Fighter : la garde passe par
      // `blocking` (pose de garde côté Stickman).
      if (state === 'BLOCKSTUN') f.applyInput(input({ blockHigh: true }));
      for (let i = 0; i < 5; i++) { f.update(DT); s.update(DT); }
      const expected = state === 'BLOCKSTUN' ? 'IDLE' : state;
      check(`état ${state} : render sans erreur`, f.state === expected, `state=${f.state}`);
      const ctx = makeCtx();
      s.render(ctx);
      if (state === 'BLOCKSTUN') {
        // Garde : mains devant la tête (os 6/7), pas de comparaison à l'idle.
        const pts = drawnPts(ctx);
        const head = ctx.calls.find((c) => c.name === 'arc');
        check('BLOCKSTUN (garde) : mains devant la tête',
          pts[14][0] > head.args[0] && pts[16][0] > head.args[0]
            && Math.abs(pts[14][1] - head.args[1]) < 0.4 * RENDER.stickmanScale,
          JSON.stringify({ tete: head.args, handL: pts[14] }));
      }
    } catch (e) {
      threw = e;
    }
    check(`état ${state} : pas d'exception`, threw === null, String(threw));
  }
}

// --- 6. 100 rendus sans erreur ----------------------------------------------------
{
  let threw = null;
  try {
    const f = new Fighter('p1', 480, 1);
    const s = new Stickman(f, { core: '#ff2040', glow: '#ff00ff', accent: '#ffff00' });
    const ctx = makeCtx();
    for (let i = 0; i < 100; i++) {
      f.applyInput(input({ moveRight: i % 20 < 10, jump: i % 37 === 0 }));
      f.update(DT); s.update(DT); s.render(ctx);
    }
  } catch (e) {
    threw = e;
  }
  check('100 cycles update+render sans exception', threw === null, String(threw));
}

// --- 7. Fantômes : uniquement pendant un mouvement rapide (rush/dash) ----------
{
  const { ANIMATION } = await import(pathToFileURL(join(out, 'config', 'GameConfig.js')).href);
  const palette = { core: '#ff2040', glow: '#ff00ff', accent: '#ffff00' };
  const strokes = (ctx) => ctx.calls.filter((c) => c.name === 'stroke').length;

  // Idle + marche (4.5 px/frame < ANIMATION.ghostSpeedPx) : aucun fantôme.
  const f = new Fighter('p1', 480, 1);
  const s = new Stickman(f, palette);
  const idleCtx = makeCtx();
  for (let i = 0; i < 10; i++) { f.applyInput(input({})); f.update(DT); s.update(DT); }
  s.render(idleCtx);
  check('idle : aucun fantôme (2 strokes = squelette seul)', strokes(idleCtx) === 2, `strokes=${strokes(idleCtx)}`);
  const walkCtx = makeCtx();
  for (let i = 0; i < 10; i++) { f.applyInput(input({ moveRight: true })); f.update(DT); s.update(DT); }
  s.render(walkCtx);
  check('marche : aucun fantôme (pas de double contour)', strokes(walkCtx) === 2, `strokes=${strokes(walkCtx)}`);

  // Rush (dash, 12 px/frame) : fantômes dessinés et décalés dans le sens du mouvement.
  const rushCtx = makeCtx();
  for (let i = 0; i < 5; i++) { f.applyInput(input({ rush: true })); f.update(DT); s.update(DT); }
  check('rush : état RUSH atteint', f.state === 'RUSH', `state=${f.state}`);
  s.render(rushCtx);
  check('RUSH : fantômes dessinés (2 + ghostCount strokes)',
    strokes(rushCtx) === 2 + ANIMATION.ghostCount, `strokes=${strokes(rushCtx)}`);
  // Décalage : chaque fantôme est ancré à un x passé différent (derrière le
  // corps), donc les cercles de tête (arc) portent des x distincts.
  const arcX = rushCtx.calls.filter((c) => c.name === 'arc').map((c) => c.args[0]);
  check('RUSH : fantômes décalés (têtes à des x distincts)',
    arcX.length === 1 + ANIMATION.ghostCount && new Set(arcX).size >= 2,
    JSON.stringify(arcX));

  // Buffer partiellement rempli : aucun bonhomme idle figé au spawn. Au 1er
  // frame de dash, 1 seule pose est enregistrée → 0 fantôme (ghostCount > 1
  // exigé) ; les slots non écrits (idlePose @ spawn) ne sont jamais dessinés.
  const f2 = new Fighter('p1', 480, 1);
  const s2 = new Stickman(f2, palette);
  const firstCtx = makeCtx();
  f2.applyInput(input({ rush: true })); f2.update(DT); s2.update(DT); s2.render(firstCtx);
  check('1er frame de dash : pas de fantôme idle au spawn (1 arc = tête seule)',
    strokes(firstCtx) === 2, `strokes=${strokes(firstCtx)}`);

  // Miroir (facing -1) : le miroir du ctx (scale(-1,1)) ne doit PAS déplacer
  // les fantômes en espace écran. Deux combattants parcourant la même trajectoire
  // monde (480 → 540, 10 px/frame) doivent produire les mêmes x écran de tête,
  // sinon le scale(-1,1) reflète la traîne (x écran = 2·corps - x monde) et le
  // ghost est « éjecté » de l'autre côté du corps.
  const traj = (facing) => {
    const fx = new Fighter('p1', 480, facing);
    const sx = new Stickman(fx, palette);
    const c = makeCtx();
    for (let i = 0; i < 6; i++) {
      fx.applyInput(input({}));
      fx.x += 10; // trajectoire monde identique dans les deux cas
      fx.update(DT); sx.update(DT);
    }
    c.calls.length = 0;
    sx.render(c);
    return c.calls.filter((x) => x.name === 'arc').map((x) => x.args[0]);
  };
  const rightXs = traj(1);
  const leftXs = traj(-1);
  check('miroir : même trajectoire monde → mêmes x écran de fantômes',
    rightXs.length === leftXs.length && rightXs.length >= 2
      && rightXs.every((x, i) => near(x, leftXs[i], 1e-6)),
    `right=${JSON.stringify(rightXs)} left=${JSON.stringify(leftXs)}`);

  // Retour au repos : les fantômes disparaissent (pas de résidu figé).
  const restCtx = makeCtx();
  for (let i = 0; i < 30; i++) { f.applyInput(input({})); f.update(DT); s.update(DT); }
  s.render(restCtx);
  check('retour idle : fantômes purgés (2 strokes)', strokes(restCtx) === 2, `strokes=${strokes(restCtx)}`);
}

rmSync(out, { recursive: true, force: true });

console.log(failures === 0 ? '\nSTICKMAN UNIT: PASS' : `\nSTICKMAN UNIT: FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
