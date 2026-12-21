/**
 * Test unitaire du HUD de combat (T-020) : src/ui/HUD.ts.
 * Compile le module TS en strict vers un dossier temporaire, l'importe dans Node,
 * puis valide avec un faux CanvasRenderingContext2D (journal ordonné) :
 * traîne de dégâts (ghost) + délai + drain, snap sur hausse, clamp ≥ 0,
 * combo pop/fade, timer ceil, pips best-of-3, messages FIGHT!/K.O./PERFECT,
 * reset, smoke N frames, couleurs ⊂ PALETTE/FIGHTER_PALETTES.
 * Zéro framework : `node tests/hud.unit.mjs`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');
const out = mkdtempSync(join(tmpdir(), 'hud-unit-'));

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
    '--exactOptionalPropertyTypes', '--noEmit', false, '--outDir', out,
    join(src, 'ui', 'HUD.ts'), join(src, 'config', 'GameConfig.ts'), join(src, 'config', 'Colors.ts'),
    join(src, 'core', 'Math.ts'), join(src, 'effects', 'NeonGlow.ts'),
  ], { stdio: 'pipe' });
  console.log('  OK   tsc --strict compile HUD.ts');
} catch (e) {
  failures++;
  console.error('  FAIL tsc --strict compile HUD.ts\n' + String(e.stderr ?? e));
}

writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');
const { HUD } = await import(pathToFileURL(join(out, 'ui', 'HUD.js')).href);
const { HUD: HUD_CFG, RESOLUTION, FIGHTER, ROUND, TIMING } = await import(pathToFileURL(join(out, 'config', 'GameConfig.js')).href);
const { PALETTE, FIGHTER_PALETTES } = await import(pathToFileURL(join(out, 'config', 'Colors.js')).href);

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
  c.closePath = () => log('closePath', []);
  c.moveTo = (x, y) => log('moveTo', [x, y]);
  c.lineTo = (x, y) => log('lineTo', [x, y]);
  c.arc = (...a) => log('arc', a);
  c.rect = (...a) => log('rect', a);
  c.stroke = () => log('stroke', []);
  c.fill = () => log('fill', []);
  c.fillRect = (...a) => log('fillRect', [...a, c._fillStyle]);
  c.strokeRect = (...a) => log('strokeRect', a);
  c.fillText = (t, x, y) => log('fillText', [t, x, y]);
  c.translate = (x, y) => log('translate', [x, y]);
  c.scale = (x, y) => log('scale', [x, y]);
  c.setTransform = (...a) => log('setTransform', a);
  c.transform = (...a) => log('transform', a);
  c.createLinearGradient = (...a) => {
    log('createLinearGradient', a);
    return { addColorStop: (o, col) => log('addColorStop', [o, col]) };
  };
  return c;
}

/** Indices des appels nommés (type 'call'). */
const callsOf = (ctx, name) => ctx.calls.filter((e) => e[0] === 'call' && e[1] === name);
/** Valeur du champ après le i-ème 'set'. */
const setsOf = (ctx, field) => ctx.calls.filter((e) => e[0] === 'set' && e[1] === field);
/** Textes fillText hors timer central (timer = x centre écran). */
const texts = (ctx) => callsOf(ctx, 'fillText').filter((e) => e[2][1] !== RESOLUTION.width / 2).map((e) => e[2][0]);
/** Rend et ne retourne que les entrées de journal de CE rendu. */
const renderSlice = (hud, ctx) => { const start = ctx.calls.length; hud.render(ctx); return ctx.calls.slice(start); };
/** Textes d'un slice de journal. */
const sliceTexts = (slice) => slice.filter((e) => e[0] === 'call' && e[1] === 'fillText' && e[2][1] !== RESOLUTION.width / 2).map((e) => e[2][0]);
/** Nombre de fillRect de traîne dans un slice. */
const sliceGhost = (slice) => slice.filter((e) => e[0] === 'call' && e[1] === 'fillRect' && e[2][4] === PALETTE.hudGhost).length;
/** Texte du timer central. */
const timerText = (ctx) => { const t = callsOf(ctx, 'fillText').filter((e) => e[2][1] === RESOLUTION.width / 2); return t.at(-1)?.[2][0]; };

/** État HUD par défaut. */
const state = (over = {}) => ({
  p1Health: FIGHTER.maxHealth, p2Health: FIGHTER.maxHealth,
  p1Combo: 0, p2Combo: 0, timerSeconds: 99, p1Wins: 0, p2Wins: 0, ...over,
});

// 2) Traîne de dégâts : baisse → ghost > shown, puis égalité après délai + drain complet.
{
  const hud = new HUD();
  const s = state({ p1Health: 70 });
  hud.sync(s);
  hud.render(makeCtx());
  const ctx = makeCtx();
  // Après 1 frame de sync, ghost == shown (pas encore de frame de update).
  hud.render(ctx);
  check('ghost : segment de traîne dessiné après baisse de vie', sliceGhost(renderSlice(hud, ctx)) >= 1);
  // Attendre le délai puis drainer entièrement.
  const drainFrames = Math.ceil(FIGHTER.maxHealth / (HUD_CFG.ghostDrainPerSecond * TIMING.fixedDt)) + HUD_CFG.ghostDelayFrames + 5;
  let last = [];
  for (let i = 0; i < drainFrames; i++) { hud.update(TIMING.fixedDt); last = renderSlice(hud, ctx); }
  eq('ghost : traîne refermée après délai + drain', sliceGhost(last), 0);
}

// 3) Hausse de vie (reset) → snap ghost === shown (aucune traîne).
{
  const hud = new HUD();
  hud.sync(state({ p1Health: 40 }));
  for (let i = 0; i < 5; i++) hud.update(TIMING.fixedDt);
  hud.reset();
  const ctx = makeCtx();
  hud.render(ctx);
  const ghost = callsOf(ctx, 'fillRect').filter((e) => e[2][2] === PALETTE.hudGhost);
  eq('reset : aucune traîne après snap', ghost.length, 0);
  // Hausse via sync directement.
  const hud2 = new HUD();
  hud2.sync(state({ p1Health: 30 }));
  for (let i = 0; i < HUD_CFG.ghostDelayFrames + 10; i++) hud2.update(TIMING.fixedDt);
  hud2.sync(state({ p1Health: 80 }));
  const ctx2 = makeCtx();
  hud2.render(ctx2);
  eq('sync hausse : ghost == shown (pas de traîne)', callsOf(ctx2, 'fillRect').filter((e) => e[2][2] === PALETTE.hudGhost).length, 0);
}

// 4) Ghost jamais négatif, vie clampée ≥ 0.
{
  const hud = new HUD();
  const ctx = makeCtx();
  hud.sync(state({ p1Health: -50 }));
  for (let i = 0; i < 200; i++) { hud.update(TIMING.fixedDt); hud.render(ctx); }
  const fills = callsOf(ctx, 'fillRect').map((e) => e[2]);
  check('clamp : aucune largeur négative', fills.every(([, , w]) => w >= 0));
  hud.sync(state({ p1Health: 1000 }));
  for (let i = 0; i < 10; i++) { hud.update(TIMING.fixedDt); hud.render(ctx); }
  check('clamp : vie > max bornée (largeur ≤ barWidth)', callsOf(ctx, 'fillRect').slice(-40).every((e) => e[2][2] <= HUD_CFG.barWidth));
}

// 5) Combo : 0→3 dessiné, puis disparaît après comboFadeFrames updates.
{
  const hud = new HUD();
  hud.sync(state({ p1Combo: 3 }));
  const ctx = makeCtx();
  hud.render(ctx);
  check('combo : "3 HITS" dessiné', texts(ctx).includes('3 HITS'));
  hud.sync(state({ p1Combo: 0 }));
  hud.update(TIMING.fixedDt); // Une frame de fondu : alpha = (fadeFrames - 1) / fadeFrames < 1.
  const fadeSlice = renderSlice(hud, ctx);
  check('combo : fondu en cours (alpha < 1)', fadeSlice.some((e) => e[0] === 'set' && e[1] === 'globalAlpha' && e[2] < 1));
  let last = [];
  for (let i = 0; i < HUD_CFG.comboFadeFrames; i++) { hud.update(TIMING.fixedDt); last = renderSlice(hud, ctx); }
  eq('combo : plus de texte après fondu', sliceTexts(last).length, 0);
}

// 6) Timer : ceil.
{
  const hud = new HUD();
  const ctx = makeCtx();
  hud.sync(state({ timerSeconds: 99 })); hud.render(ctx);
  eq('timer : 99 → "99"', timerText(ctx), '99');
  hud.sync(state({ timerSeconds: 0.4 })); hud.render(ctx);
  eq('timer : 0.4 → "1"', timerText(ctx), '1');
  hud.sync(state({ timerSeconds: 0 })); hud.render(ctx);
  eq('timer : 0 → "0"', timerText(ctx), '0');
  eq('timer : rouge ≤ timerLowSeconds', setsOf(ctx, 'fillStyle').at(-1)?.[2], PALETTE.damageRed);
}

// 7) Pips best-of-3 : wins [1,0] → 1 pip plein P1, 0 P2.
{
  const hud = new HUD();
  const ctx = makeCtx();
  hud.sync(state({ p1Wins: 1, p2Wins: 0 }));
  hud.render(ctx);
  // Pips pleins = appels fill() hors cadre ; les pips vides utilisent stroke() (drawNeonLine).
  const fills = callsOf(ctx, 'fill').length;
  eq('pips : 1 pip plein (fill) pour P1', fills, 1);
  hud.sync(state({ p1Wins: 2, p2Wins: 2 }));
  const ctx2 = makeCtx();
  hud.render(ctx2);
  eq('pips : 2 pips pleins par joueur', callsOf(ctx2, 'fill').length, 2 * ROUND.roundsToWin);
}

// 8) Messages : notifyKo → "K.O." puis disparaît ; notifyFight écrase.
{
  const hud = new HUD();
  const ctx = makeCtx();
  hud.notifyKo();
  hud.render(ctx);
  check('message : K.O. dessiné', texts(ctx).includes('K.O.'));
  let last = [];
  for (let i = 0; i < HUD_CFG.koFrames; i++) { hud.update(TIMING.fixedDt); last = renderSlice(hud, ctx); }
  eq('message : K.O. disparaît après koFrames', sliceTexts(last).length, 0);
  hud.notifyFight();
  hud.render(ctx);
  check('message : notifyFight écrase → FIGHT!', texts(ctx).includes('FIGHT!'));
  hud.notifyPerfect();
  hud.render(ctx);
  check('message : notifyPerfect écrase → PERFECT', texts(ctx).includes('PERFECT'));
}

// 9) reset() purge tout (combo, message, ghost).
{
  const hud = new HUD();
  hud.sync(state({ p1Combo: 5, p1Health: 20 }));
  hud.notifyKo();
  hud.reset();
  const ctx = makeCtx();
  hud.render(ctx);
  eq('reset : aucun texte (combo + message purgés)', texts(ctx).length, 0);
  eq('reset : aucune traîne', callsOf(ctx, 'fillRect').filter((e) => e[2][4] === PALETTE.hudGhost).length, 0);
}

// 10) Smoke N frames update+render, pile équilibrée, couleurs ⊂ palettes.
{
  const hud = new HUD();
  const ctx = makeCtx();
  const s = state();
  hud.notifyFight();
  for (let i = 0; i < 300; i++) {
    s.p1Health = Math.max(0, s.p1Health - 0.4);
    s.p2Health = Math.max(0, s.p2Health - 0.3);
    s.p1Combo = i % 7;
    s.timerSeconds = Math.max(0, 99 - i * 0.33);
    hud.sync(s);
    hud.update(TIMING.fixedDt);
    hud.render(ctx);
  }
  eq('smoke : pile save/restore équilibrée', ctx.depth, 0);
  const allowed = new Set([...Object.values(PALETTE), ...FIGHTER_PALETTES.flatMap((p) => [p.core, p.glow, p.accent])]);
  const used = new Set([
    ...setsOf(ctx, 'fillStyle').map((e) => e[2]).filter((v) => typeof v === 'string'),
    ...setsOf(ctx, 'strokeStyle').map((e) => e[2]).filter((v) => typeof v === 'string'),
    ...setsOf(ctx, 'shadowColor').map((e) => e[2]),
    ...callsOf(ctx, 'addColorStop').map((e) => e[2][1]),
  ]);
  const unknown = [...used].filter((v) => !allowed.has(v));
  eq('smoke : couleurs ⊂ PALETTE/FIGHTER_PALETTES', unknown, []);
}

rmSync(out, { recursive: true, force: true });
console.log(failures === 0 ? '\nHUD : tous les tests passent.' : `\nHUD : ${failures} échec(s).`);
process.exit(failures === 0 ? 0 : 1);
