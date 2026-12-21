/**
 * Test unitaire du glow néon (T-018) : src/effects/NeonGlow.ts.
 * Compile le module TS en strict vers un dossier temporaire, l'importe dans Node,
 * puis valide avec un faux CanvasRenderingContext2D (journal ordonné) :
 * ordre halo(lighter, flou) → core(source-over, net), un seul beginPath,
 * overrides blur/width, cercle sans fill, texte double fillText, restauration
 * des sentinelles, couleurs ⊂ PALETTE, et smoke perf.
 * Zéro framework : `node tests/neon-glow.unit.mjs`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');
const out = mkdtempSync(join(tmpdir(), 'neon-glow-unit-'));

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
    '--exactOptionalPropertyTypes', '--outDir', out, join(src, 'effects', 'NeonGlow.ts'), join(src, 'config', 'Colors.ts'),
  ], { stdio: 'pipe' });
  console.log('  OK   tsc --strict compile NeonGlow.ts');
} catch (e) {
  failures++;
  console.error('  FAIL tsc --strict compile NeonGlow.ts\n' + String(e.stderr ?? e));
}

writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');
const { drawNeonLine, drawNeonCircle, drawNeonText } = await import(pathToFileURL(join(out, 'effects', 'NeonGlow.js')).href);
const { RENDER, NEON } = await import(pathToFileURL(join(out, 'config', 'GameConfig.js')).href);
const { PALETTE } = await import(pathToFileURL(join(out, 'config', 'Colors.js')).href);

/**
 * Faux CanvasRenderingContext2D : journal ordonné `calls` de ['set', champ, valeur]
 * et ['call', méthode, args]. save()/restore() snapshottent et restaurent tous les champs.
 */
function makeCtx() {
  const FIELDS = ['globalCompositeOperation', 'strokeStyle', 'fillStyle', 'lineWidth', 'shadowColor',
    'shadowBlur', 'font', 'textAlign', 'textBaseline', 'lineCap', 'lineJoin', 'globalAlpha'];
  const c = { calls: [], depth: 0 };
  c.lineWidth = 1;
  c.shadowBlur = 0;
  c.globalAlpha = 1;
  c.lineCap = '';
  c.lineJoin = '';
  c.globalCompositeOperation = 'source-over';
  for (const f of FIELDS) {
    Object.defineProperty(c, f, {
      get: () => c['_' + f],
      set: (v) => { c['_' + f] = v; c.calls.push(['set', f, v]); },
      configurable: true,
    });
  }
  const log = (m, args) => c.calls.push(['call', m, args]);
  c.save = () => { c.depth++; log('save', []); c._stack = c._stack ?? []; c._stack.push(c.snapshot()); };
  c.restore = () => { c.depth--; log('restore', []); const s = c._stack.pop(); if (s) c.apply(s); };
  c.snapshot = () => Object.fromEntries(FIELDS.map((f) => [f, c['_' + f]]));
  c.apply = (s) => { for (const f of FIELDS) c['_' + f] = s[f]; };
  c.beginPath = () => log('beginPath', []);
  c.moveTo = (x, y) => log('moveTo', [x, y]);
  c.lineTo = (x, y) => log('lineTo', [x, y]);
  c.arc = (...a) => log('arc', a);
  c.stroke = () => log('stroke', []);
  c.fill = () => log('fill', []);
  c.fillText = (t, x, y) => log('fillText', [t, x, y]);
  return c;
}

/** Indices des appels nommés (type 'call'). */
const callsOf = (ctx, name) => ctx.calls.filter((e) => e[0] === 'call' && e[1] === name);
/** Valeur du champ après le i-ème 'set'. */
const setsOf = (ctx, field) => ctx.calls.filter((e) => e[0] === 'set' && e[1] === field);

// 2) drawNeonLine : ordre halo → core, pile équilibrée.
{
  const ctx = makeCtx();
  drawNeonLine(ctx, 0, 0, 10, 20, { glow: PALETTE.magenta, core: PALETTE.white });
  const names = ctx.calls.filter((e) => e[0] === 'call').map((e) => e[1]);
  eq('line : ordre save→beginPath/moveTo/lineTo/stroke/stroke→restore', names, ['save', 'beginPath', 'moveTo', 'lineTo', 'stroke', 'stroke', 'restore']);
  eq('line : pile équilibrée', ctx.depth, 0);
  eq('line : moveTo/lineTo aux coordonnées', [callsOf(ctx, 'moveTo')[0]?.[2], callsOf(ctx, 'lineTo')[0]?.[2]], [[0, 0], [10, 20]]);
  eq('line : 2 stroke, 1 beginPath', [callsOf(ctx, 'stroke').length, callsOf(ctx, 'beginPath').length], [2, 1]);
  eq('line : lineCap/lineJoin round posés avant le 1er stroke', [setsOf(ctx, 'lineCap')[0]?.[2], setsOf(ctx, 'lineJoin')[0]?.[2]], ['round', 'round']);
  // Halo (1er stroke) : lighter, glow, blur défaut ; core (2e) : source-over, core, blur 0.
  const set = (field, v, i) => setsOf(ctx, field)[i]?.[2];
  const gco = setsOf(ctx, 'globalCompositeOperation').map((e) => e[2]);
  eq('line : composite halo=lighter puis core=source-over', gco, ['lighter', 'source-over']);
  eq('line : shadowColor halo = glow', set('shadowColor', 0, 0), PALETTE.magenta);
  eq('line : shadowBlur halo = RENDER.glowBlur', set('shadowBlur', 0, 0), RENDER.glowBlur);
  eq('line : shadowBlur core = 0', set('shadowBlur', 1, 1), 0);
  const ss = setsOf(ctx, 'strokeStyle').map((e) => e[2]);
  eq('line : strokeStyle halo=glow, core=core', ss, [PALETTE.magenta, PALETTE.white]);
  eq('line : lineWidth core = limbWidth par défaut', setsOf(ctx, 'lineWidth').map((e) => e[2]).filter((w) => w === RENDER.limbWidth).length >= 1, true);
}

// 3) drawNeonLine : blur/width fournis écrasent les défauts.
{
  const ctx = makeCtx();
  drawNeonLine(ctx, 0, 0, 1, 1, { glow: PALETTE.cyan, core: PALETTE.white, blur: 3, width: 9 });
  const widths = setsOf(ctx, 'lineWidth').map((e) => e[2]);
  check('line : width fourni écrase le défaut', widths.includes(9) && !widths.includes(RENDER.limbWidth), JSON.stringify(widths));
  check('line : halo épaissi × multiplier', widths.includes(9 * NEON.haloWidthMultiplier), JSON.stringify(widths));
  const blurs = setsOf(ctx, 'shadowBlur').map((e) => e[2]);
  eq('line : blur fourni écrase glowBlur', blurs, [3, 0]);
}

// 4) drawNeonCircle : 1 beginPath, 1 arc, 2 stroke, pas de fill.
{
  const ctx = makeCtx();
  drawNeonCircle(ctx, 5, 6, 7, { glow: PALETTE.yellow, core: PALETTE.white });
  eq('circle : 1 beginPath, 1 arc, 2 stroke', [callsOf(ctx, 'beginPath').length, callsOf(ctx, 'arc').length, callsOf(ctx, 'stroke').length], [1, 1, 2]);
  eq('circle : aucun fill', callsOf(ctx, 'fill').length, 0);
  eq('circle : arc(cx,cy,r,0,2π)', callsOf(ctx, 'arc')[0]?.[2], [5, 6, 7, 0, Math.PI * 2]);
  const gco = setsOf(ctx, 'globalCompositeOperation').map((e) => e[2]);
  eq('circle : halo lighter puis core source-over', gco, ['lighter', 'source-over']);
  eq('circle : pile équilibrée', ctx.depth, 0);
}

// 5) drawNeonText : 2 fillText mêmes coordonnées, défauts uiFont/center/middle.
{
  const ctx = makeCtx();
  drawNeonText(ctx, 'K.O.', 40, 50, { glow: PALETTE.magenta, core: PALETTE.white });
  const ft = callsOf(ctx, 'fillText');
  eq('text : 2 fillText', ft.length, 2);
  eq('text : mêmes coordonnées et libellé', ft.map((e) => e[2]), [['K.O.', 40, 50], ['K.O.', 40, 50]]);
  eq('text : défauts font/align/baseline posés avant le halo', [setsOf(ctx, 'font')[0]?.[2], setsOf(ctx, 'textAlign')[0]?.[2], setsOf(ctx, 'textBaseline')[0]?.[2]], [RENDER.uiFont, 'center', 'middle']);
  const blurs = setsOf(ctx, 'shadowBlur').map((e) => e[2]);
  eq('text : halo textBlur puis core 0', blurs, [NEON.textBlur, 0]);
  const gco = setsOf(ctx, 'globalCompositeOperation').map((e) => e[2]);
  eq('text : halo lighter puis core source-over', gco, ['lighter', 'source-over']);
  eq('text : fillStyle halo=glow, core=core', setsOf(ctx, 'fillStyle').map((e) => e[2]), [PALETTE.magenta, PALETTE.white]);
  eq('text : pile équilibrée', ctx.depth, 0);
  // Overrides explicites.
  const ctx2 = makeCtx();
  drawNeonText(ctx2, 'X', 0, 0, { glow: PALETTE.cyan, core: PALETTE.white, font: 'bold 72px serif', align: 'left', baseline: 'top', blur: 5 });
  eq('text : overrides font/align/baseline/blur', [setsOf(ctx2, 'font')[0]?.[2], setsOf(ctx2, 'textAlign')[0]?.[2], setsOf(ctx2, 'textBaseline')[0]?.[2], setsOf(ctx2, 'shadowBlur')[0]?.[2]], ['bold 72px serif', 'left', 'top', 5]);
}

// 6) Restauration des sentinelles posées avant appel.
{
  const ctx = makeCtx();
  const sentinel = { globalCompositeOperation: 'multiply', strokeStyle: '#123456', fillStyle: '#654321', lineWidth: 11,
    shadowColor: '#abcdef', shadowBlur: 33, font: 'sentinel', textAlign: 'start', textBaseline: 'alphabetic',
    lineCap: 'butt', lineJoin: 'bevel', globalAlpha: 0.5 };
  for (const [k, v] of Object.entries(sentinel)) ctx['_' + k] = v;
  drawNeonLine(ctx, 0, 0, 1, 1, { glow: PALETTE.cyan, core: PALETTE.white });
  drawNeonCircle(ctx, 0, 0, 1, { glow: PALETTE.cyan, core: PALETTE.white });
  drawNeonText(ctx, 'T', 0, 0, { glow: PALETTE.cyan, core: PALETTE.white });
  const after = Object.fromEntries(Object.keys(sentinel).map((k) => [k, ctx['_' + k]]));
  eq('sentinelles : état restauré après les 3 helpers', after, sentinel);
  eq('sentinelles : pile vide', ctx.depth, 0);
}

// 7) Couleurs utilisées ⊂ PALETTE.
{
  const ctx = makeCtx();
  const colors = new Set(Object.values(PALETTE));
  drawNeonLine(ctx, 0, 0, 1, 1, { glow: PALETTE.magenta, core: PALETTE.cyan });
  drawNeonCircle(ctx, 0, 0, 1, { glow: PALETTE.yellow, core: PALETTE.violet });
  drawNeonText(ctx, 'Z', 0, 0, { glow: PALETTE.titlePink, core: PALETTE.titleCyan });
  const used = ctx.calls.filter((e) => e[0] === 'set' && (e[1] === 'strokeStyle' || e[1] === 'fillStyle' || e[1] === 'shadowColor')).map((e) => e[2]);
  check('couleurs : toutes issues de PALETTE', used.every((c) => colors.has(c)), JSON.stringify(used));
}

// 8) Smoke perf : 10 000 drawNeonLine < 50 ms (ctx muet : le journal fausserait la mesure).
{
  const ctx = new Proxy({}, {
    get: (_t, p) => (p === Symbol.toStringTag ? undefined : () => {}),
    set: () => true,
  });
  const style = { glow: PALETTE.cyan, core: PALETTE.white };
  const t0 = performance.now();
  for (let i = 0; i < 10000; i++) drawNeonLine(ctx, i, i + 1, i + 2, i + 3, style);
  const elapsed = performance.now() - t0;
  check('perf : 10 000 drawNeonLine < 50 ms', elapsed < 50, `${elapsed.toFixed(2)} ms`);
}

rmSync(out, { recursive: true, force: true });
console.log(failures === 0 ? '\nneon-glow.unit : OK' : `\nneon-glow.unit : ${failures} échec(s)`);
process.exit(failures === 0 ? 0 : 1);
