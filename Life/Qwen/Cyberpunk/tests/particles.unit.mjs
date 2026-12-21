/**
 * Test unitaire du système de particules (T-016) : src/effects/ParticleSystem.ts.
 * Compile le module TS en strict vers un dossier temporaire, l'importe dans Node,
 * puis valide : pool plafonné, espérance de vie par type, gravité, drag, ring
 * dilatable, texte capturé, clear(), perf 300 particules et composite additif.
 * Zéro framework : `node tests/particles.unit.mjs`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');
const out = mkdtempSync(join(tmpdir(), 'particles-unit-'));

let failures = 0;
const check = (name, cond, detail = '') => {
  if (cond) {
    console.log(`  OK   ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
};
const eq = (name, actual, expected) =>
  check(name, JSON.stringify(actual) === JSON.stringify(expected), `${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);

// 1) Compilation strict (options du projet).
const tscBin = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
try {
  execFileSync(process.execPath, [
    tscBin,
    '--strict', '--target', 'ES2022', '--module', 'CommonJS',
    '--moduleResolution', 'Node10', '--noUncheckedIndexedAccess',
    '--exactOptionalPropertyTypes', '--outDir', out, join(src, 'effects', 'ParticleSystem.ts'),
  ], { stdio: 'pipe' });
  console.log('  OK   tsc --strict compile ParticleSystem.ts');
} catch (e) {
  failures++;
  console.error('  FAIL tsc --strict compile ParticleSystem.ts\n' + String(e.stderr ?? e));
}

writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');
const { ParticleSystem } = await import(pathToFileURL(join(out, 'effects', 'ParticleSystem.js')).href);
const { PARTICLES, TIMING } = await import(pathToFileURL(join(out, 'config', 'GameConfig.js')).href);

const DT = TIMING.fixedDt; // 1 frame à 60 Hz.
const step = (ps, frames) => { for (let i = 0; i < frames; i++) ps.update(DT); };

/** Fake CanvasRenderingContext2D : capture les appels utiles aux assertions. */
function makeCtx() {
  const c = {
    composite: 'source-over',
    stack: [],
    arcs: [],
    texts: [],
    alphas: [],
    strokes: 0,
    fills: 0,
    lineWidth: 1,
    fillStyle: '',
    strokeStyle: '',
    font: '',
    globalAlpha: 1,
    textAlign: '',
    textBaseline: '',
    save() { this.stack.push({ alpha: this.globalAlpha, composite: this.composite }); },
    restore() {
      const s = this.stack.pop();
      if (s) { this.globalAlpha = s.alpha; this.globalCompositeOperation = s.composite; }
    },
    points: [],
    beginPath() {},
    moveTo(x, y) { this.points.push({ x, y }); },
    lineTo() { this.strokes++; },
    arc(_x, _y, r) { this.arcs.push(r); this.fills++; },
    stroke() { this.strokes++; },
    fill() { this.fills++; },
    fillText(t, x, y) { this.texts.push({ t, x, y, alpha: this.globalAlpha, font: this.font }); },
  };
  // Capture du composite pendant le draw : on l'observe via un getter proxy-able.
  let current = 'source-over';
  Object.defineProperty(c, 'globalCompositeOperation', {
    get: () => current,
    set: (v) => { current = v; c.composite = v; },
    configurable: true,
  });
  return c;
}

// 2) spawnBurst spark : count actif puis mort après sa vie.
{
  const ps = new ParticleSystem();
  eq('spark : actif initial 0', ps.activeCount(), 0);
  ps.spawnBurst(100, 100, { kind: 'spark', color: '#00ffff', count: 20 });
  eq('spark : activeCount == count', ps.activeCount(), 20);
  step(ps, PARTICLES.life + 5);
  eq('spark : toutes mortes après leur vie', ps.activeCount(), 0);
}

// 3) Plafond du pool : 10 × koCount spawns → jamais plus de PARTICLES.max.
{
  const ps = new ParticleSystem();
  for (let i = 0; i < 10; i++) {
    ps.spawnBurst(100 + i, 100, { kind: 'spark', color: '#ff00ff', count: PARTICLES.koCount });
  }
  check('plafond : activeCount <= max', ps.activeCount() <= PARTICLES.max, `${ps.activeCount()} > ${PARTICLES.max}`);
  eq('plafond : activeCount == max quand saturé', ps.activeCount(), PARTICLES.max);
  // Le recyclage circulaire ne throw pas et continue de tourner.
  step(ps, PARTICLES.life + 5);
  eq('plafond : tout meurt après la vie', ps.activeCount(), 0);
}

// 4) Gravité : un projeté vers le haut retombe (trajectoire en cloche).
{
  const ps = new ParticleSystem();
  const ctx = makeCtx();
  ps.spawnBurst(0, 0, { kind: 'text', color: '#ffffff', text: 'X', speed: 10, gravity: PARTICLES.gravity, life: 100000 });
  const ys = [];
  for (let i = 0; i < 40; i++) {
    ps.update(DT);
    ctx.texts.length = 0;
    ps.render(ctx);
    ys.push(ctx.texts[0]?.y ?? NaN);
  }
  const minY = Math.min(...ys);
  check('gravité : la trajectoire remonte puis retombe', ys[0] < 0 && ys[39] > minY + 1, `y0=${ys[0]} yEnd=${ys[39]} minY=${minY}`);
}

// 5) Drag : la vélocité décroît (déplacement horizontal par fenêtre de 2 frames).
{
  const ps = new ParticleSystem();
  const ctx = makeCtx();
  ps.spawnBurst(0, 0, { kind: 'spark', color: '#ffff00', count: 4, speed: 9, gravity: 0, life: 100000 });
  const maxAbsX = () => {
    ctx.points.length = 0;
    ps.render(ctx);
    let m = 0;
    for (const pt of ctx.points) m = Math.max(m, Math.abs(pt.x));
    return m;
  };
  let prev = maxAbsX();
  ps.update(DT); ps.update(DT);
  const after1 = maxAbsX();
  const d1 = after1 - prev;
  prev = after1;
  ps.update(DT); ps.update(DT);
  const d2 = maxAbsX() - prev;
  check('drag : déplacement par frame décroît', Math.abs(d2) < Math.abs(d1), `d1=${d1} d2=${d2}`);
}

// 6) Ring : rayon croissant via fake ctx.
{
  const ps = new ParticleSystem();
  const ctx = makeCtx();
  ps.spawnRing(50, 50, '#ff00ff');
  eq('ring : 1 active', ps.activeCount(), 1);
  ps.render(ctx);
  const r0 = Math.max(...ctx.arcs);
  ctx.arcs.length = 0;
  step(ps, 5);
  ps.render(ctx);
  const r1 = Math.max(...ctx.arcs);
  check('ring : rayon croissant', r1 > r0, `r0=${r0} r1=${r1}`);
  step(ps, PARTICLES.ringLife + 5);
  eq('ring : mort après sa vie', ps.activeCount(), 0);
}

// 7) Text : fillText capturé, alpha décroissant.
{
  const ps = new ParticleSystem();
  const ctx = makeCtx();
  ps.spawnText(10, 20, '3 HITS', '#00ffff');
  ps.render(ctx);
  const a0 = ctx.texts[0]?.alpha ?? -1;
  step(ps, 10);
  ps.render(ctx);
  const a1 = ctx.texts[ctx.texts.length - 1]?.alpha ?? -1;
  check('text : fillText capturé et alpha décroissant', ctx.texts.length === 2 && a1 < a0 && a0 <= 1, `texts=${ctx.texts.length} a0=${a0} a1=${a1}`);
  eq('text : libellé correct', ctx.texts[0]?.t, '3 HITS');
  step(ps, PARTICLES.textLife + 5);
  eq('text : mort après sa vie', ps.activeCount(), 0);
}

// 8) dust et trail meurent à leur vie.
{
  const ps = new ParticleSystem();
  ps.spawnDust(0, 0, '#8a2be2');
  eq('dust : count par défaut', ps.activeCount(), PARTICLES.dustCount);
  ps.spawnTrail(0, 0, '#00ffff');
  eq('trail : 1 active', ps.activeCount(), PARTICLES.dustCount + 1);
  step(ps, PARTICLES.trailLife + 1);
  eq('trail : mort à sa vie', ps.activeCount(), PARTICLES.dustCount);
  step(ps, PARTICLES.dustLife + 1);
  eq('dust : mort à sa vie', ps.activeCount(), 0);
}

// 9) clear() → 0.
{
  const ps = new ParticleSystem();
  ps.spawnSparks(0, 0, '#ffffff', 50);
  ps.clear();
  eq('clear : 0 actif', ps.activeCount(), 0);
  ps.spawnBurst(0, 0, { kind: 'spark', color: '#ffffff', count: 5 });
  eq('clear : réutilisable', ps.activeCount(), 5);
}

// 10) Perf smoke : 300 particules × 120 updates (budget 60 fps).
{
  const ps = new ParticleSystem();
  while (ps.activeCount() < 300) ps.spawnSparks(0, 0, '#00ffff', 20);
  const t0 = performance.now();
  for (let f = 0; f < 120; f++) {
    ps.spawnSparks(0, 0, '#00ffff', 5);
    ps.update(DT);
  }
  const elapsed = performance.now() - t0;
  const perFrame = elapsed / 120;
  check('perf : 300+ particules, update << 16.7 ms/frame', perFrame < 16.7, `${perFrame.toFixed(3)} ms/frame`);
  check('perf : pool plafonné malgré les spawns', ps.activeCount() <= PARTICLES.max, String(ps.activeCount()));
}

// 11) render : composite 'lighter' pendant le draw, restauré après.
{
  const ps = new ParticleSystem();
  ps.spawnBurst(0, 0, { kind: 'spark', color: '#00ffff', count: 10 });
  ps.spawnRing(0, 0, '#ff00ff');
  ps.spawnText(0, 0, 'X', '#ffff00');
  ps.spawnDust(0, 0, '#8a2be2');
  ps.spawnTrail(0, 0, '#ffffff');
  const ctx = makeCtx();
  let observed = null;
  Object.defineProperty(ctx, 'globalCompositeOperation', {
    get: () => ctx.composite,
    set: (v) => { ctx.composite = v; if (v === 'lighter') observed = v; },
    configurable: true,
  });
  ctx.globalCompositeOperation = 'source-over';
  ps.render(ctx);
  check('render : composite lighter pendant le draw', observed === 'lighter', String(observed));
  check('render : composite restauré après', ctx.globalCompositeOperation === 'source-over', ctx.globalCompositeOperation);
  // Render à vide ne touche pas au contexte.
  ps.clear();
  const before = ctx.stack.length;
  ps.render(ctx);
  eq('render : no-op quand vide', ctx.stack.length, before);
}

rmSync(out, { recursive: true, force: true });
console.log(failures === 0 ? '\nparticles.unit : OK' : `\nparticles.unit : ${failures} échec(s)`);
process.exit(failures === 0 ? 0 : 1);
