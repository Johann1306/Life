/**
 * Test unitaire de l'arène cyberpunk (T-023) : src/scenes/Arena.ts.
 * Compile le module TS en strict vers un dossier temporaire, l'importe dans Node,
 * puis valide avec un faux contexte 2D (Proxy, journal ordonné) :
 * 600 frames sans exception, animation (log frame 0 ≠ frame 300), coût borné
 * et constant, déterminisme (2 instances, reset()), au plus 1 shadowBlur/frame,
 * parallaxe horizontale sans exception.
 * Zéro framework : `node tests/arena.unit.mjs`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');
const out = mkdtempSync(join(tmpdir(), 'arena-unit-'));

let failures = 0;
const check = (name, cond, detail = '') => {
  if (cond) {
    console.log(`  OK   ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
};

// 1) Compilation strict (options du projet).
const tscBin = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
try {
  execFileSync(process.execPath, [
    tscBin,
    '--strict', '--target', 'ES2022', '--module', 'CommonJS',
    '--moduleResolution', 'Node10', '--noUncheckedIndexedAccess',
    '--exactOptionalPropertyTypes', '--noEmit', false, '--outDir', out,
    join(src, 'scenes', 'Arena.ts'), join(src, 'config', 'GameConfig.ts'), join(src, 'config', 'Colors.ts'),
    join(src, 'core', 'Math.ts'), join(src, 'effects', 'NeonGlow.ts'),
  ], { stdio: 'pipe' });
  console.log('  OK   tsc --strict compile Arena.ts');
} catch (e) {
  failures++;
  console.error('  FAIL tsc --strict compile Arena.ts\n' + String(e.stderr ?? e));
}

writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');
const { Arena } = await import(pathToFileURL(join(out, 'scenes', 'Arena.js')).href);
const { RESOLUTION, PHYSICS } = await import(pathToFileURL(join(out, 'config', 'GameConfig.js')).href);

/** Faux contexte 2D : journal `calls` de ['set', champ, valeur] / ['call', méthode, args]. */
function makeCtx() {
  const c = { calls: [] };
  const FIELDS = ['fillStyle', 'strokeStyle', 'shadowColor', 'shadowBlur', 'font', 'textAlign',
    'textBaseline', 'globalCompositeOperation', 'lineWidth', 'lineCap', 'lineJoin', 'globalAlpha'];
  const store = {};
  for (const f of FIELDS) store[f] = '';
  store.shadowBlur = 0;
  store.globalAlpha = 1;
  const METHODS = ['beginPath', 'moveTo', 'lineTo', 'stroke', 'fill', 'rect', 'fillRect', 'closePath',
    'save', 'restore', 'translate', 'setTransform', 'clearRect', 'strokeRect'];
  const log = (m, args) => c.calls.push(['call', m, args]);
  const handler = {
    get(target, prop) {
      if (prop === 'calls') return target.calls;
      if (Object.prototype.hasOwnProperty.call(store, prop)) return store[prop];
      if (prop === 'createLinearGradient') return (...args) => { log(prop, args); return { addColorStop() {} }; };
      if (prop === 'fillRect') return (...args) => log(prop, args, store.fillStyle);
      if (METHODS.includes(prop)) return (...args) => log(prop, args);
      return () => undefined;
    },
    set(target, prop, value) {
      store[prop] = value;
      c.calls.push(['set', prop, value]);
      return true;
    },
  };
  return new Proxy({ calls: c.calls }, handler);
}

/** Journal d'une frame : uniquement les appels de dessin (pas les `set` de style). */
const drawLog = (ctx) => ctx.calls.filter((c) => c[0] === 'call' && c[1] !== 'createLinearGradient');
const blurSets = (ctx) => ctx.calls.filter((c) => c[0] === 'set' && c[1] === 'shadowBlur' && c[2] > 0).length;

/** Joue `frames` frames et renvoie le nombre d'opérations par frame. */
function run(arena, ctx, frames, parallaxX = 0) {
  const counts = [];
  for (let i = 0; i < frames; i++) {
    ctx.calls.length = 0;
    arena.update(1 / 60);
    arena.render(parallaxX);
    counts.push(ctx.calls.length);
  }
  return counts;
}

// --- 2. 600 frames sans exception, animation, coût borné -----------------------------
{
  const ctx = makeCtx();
  const arena = new Arena(ctx);
  let crashed = null;
  const counts = [];
  try {
    for (let i = 0; i < 600; i++) {
      ctx.calls.length = 0;
      arena.update(1 / 60);
      arena.render();
      counts.push(ctx.calls.length);
    }
  } catch (e) {
    crashed = String(e);
  }
  check('600 frames update+render sans exception', crashed === null, crashed ?? '');
  const first = JSON.stringify(drawLog(ctx));
  ctx.calls.length = 0;
  for (let i = 0; i < 300; i++) { arena.update(1 / 60); arena.render(); }
  const later = JSON.stringify(drawLog(ctx));
  check('animation : log de la frame 0 ≠ frame 300', first !== later);
  const max = Math.max(...counts);
  const min = Math.min(...counts);
  check(`coût par frame borné (≤ 400, min ${min} / max ${max})`, max <= 400, `max ${max}`);
  check('coût stable (pas de croissance : max - min ≤ 40)', max - min <= 40, `min ${min} max ${max}`);
}

// --- 3. shadowBlur ≤ 1 fois par frame --------------------------------------------
{
  const ctx = makeCtx();
  const arena = new Arena(ctx);
  let worst = 0;
  for (let i = 0; i < 120; i++) {
    ctx.calls.length = 0;
    arena.update(1 / 60);
    arena.render();
    worst = Math.max(worst, blurSets(ctx));
  }
  check('shadowBlur > 0 au plus une fois par frame', worst <= 1, `${worst}`);
}

// --- 4. Déterminisme : 2 instances identiques, reset() rejoue ----------------------
{
  const a = makeCtx();
  const b = makeCtx();
  const arenaA = new Arena(a);
  const arenaB = new Arena(b);
  run(arenaA, a, 60);
  run(arenaB, b, 60);
  check('déterminisme : deux instances même graine → log identique (60 frames)',
    JSON.stringify(a.calls) === JSON.stringify(b.calls));

  const c = makeCtx();
  const arenaC = new Arena(c);
  const log60 = () => {
    const logs = [];
    for (let i = 0; i < 60; i++) {
      c.calls.length = 0;
      arenaC.update(1 / 60);
      arenaC.render();
      logs.push(JSON.stringify(drawLog(c)));
    }
    return logs;
  };
  const before = log60();
  for (let i = 0; i < 120; i++) { arenaC.update(1 / 60); arenaC.render(); }
  arenaC.reset();
  const after = log60();
  check('reset() après 120 frames reproduit les 60 premières frames',
    JSON.stringify(before) === JSON.stringify(after));
}

// --- 5. Parallaxe ----------------------------------------------------------------
{
  const ctx = makeCtx();
  const arena = new Arena(ctx);
  let crashed = null;
  let shifted = 0;
  try {
    for (let i = 0; i < 60; i++) {
      ctx.calls.length = 0;
      arena.update(1 / 60, 200);
      arena.render(200);
      const xs = ctx.calls.filter((c) => c[0] === 'call' && (c[1] === 'fillRect' || c[1] === 'moveTo'))
        .map((c) => c[2][0]);
      ctx.calls.length = 0;
      arena.render(0);
      const xs0 = ctx.calls.filter((c) => c[0] === 'call' && (c[1] === 'fillRect' || c[1] === 'moveTo'))
        .map((c) => c[2][0]);
      if (xs.some((v, k) => v !== xs0[k])) shifted++;
    }
  } catch (e) {
    crashed = String(e);
  }
  check('render(parallaxX ≠ 0) sans exception', crashed === null, crashed ?? '');
  check('parallaxe décale des abscisses vs parallaxX = 0', shifted > 0, `${shifted}`);
}

// --- 6. Géométrie : rien d'animé clair dans la bande des stickmen (450..620) -------
{
  const ctx = makeCtx();
  const arena = new Arena(ctx);
  const { PALETTE } = await import(pathToFileURL(join(out, 'config', 'Colors.js')).href);
  const bright = [PALETTE.cyan, PALETTE.magenta, PALETTE.violet, PALETTE.yellow];
  let intruding = 0;
  for (let i = 0; i < 120; i++) {
    ctx.calls.length = 0;
    arena.update(1 / 60);
    arena.render();
    for (const c of ctx.calls) {
      if (c[0] !== 'call' || c[1] !== 'fillRect') continue;
      const [x, y, w, h] = c[2];
      const color = c[3];
      if (!bright.includes(color) || h < 8) continue;
      if (y < PHYSICS.groundY && y + h > 450) intruding++;
    }
  }
  check('aucun remplissage néon clair dans la bande 450..groundY', intruding === 0, `${intruding}`);
  check('sol sous groundY', RESOLUTION.height > PHYSICS.groundY);
}

console.log(failures === 0 ? '\narena : tous les tests passent' : `\narena : ${failures} échec(s)`);
rmSync(out, { recursive: true, force: true });
process.exit(failures === 0 ? 0 : 1);
