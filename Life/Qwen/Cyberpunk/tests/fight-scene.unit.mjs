/**
 * Test unitaire de la scène de combat (T-022) : src/scenes/FightScene.ts.
 * Compile le module TS en strict vers un dossier temporaire, l'importe dans Node,
 * puis valide avec un faux contexte 2D (Proxy), un vrai `Input` branché sur un
 * EventTarget factice et un faux AudioManager : gel d'intro puis décompte du
 * timer, K.O. forcé (manche + SFX), fin de temps, Échap → onBack une fois,
 * onMatchEnd exactement une fois, options absentes / audio null, `HUD.sync`
 * toujours le même objet d'état, 600 frames sans exception.
 * Zéro framework : `node tests/fight-scene.unit.mjs`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');
const out = mkdtempSync(join(tmpdir(), 'fight-scene-unit-'));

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
    join(src, 'scenes', 'FightScene.ts'),
  ], { stdio: 'pipe' });
  console.log('  OK   tsc --strict compile FightScene.ts');
} catch (e) {
  failures++;
  console.error('  FAIL tsc --strict compile FightScene.ts\n' + String(e.stderr ?? e));
}

writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');
const mod = (p) => import(pathToFileURL(join(out, p)).href);
const { FightScene } = await mod('scenes/FightScene.js');
const { HUD } = await mod('ui/HUD.js');
const { Input } = await mod('core/Input.js');
const { ROUND, TIMING, FIGHT_SCENE, FIGHTER, HUD: HUD_CFG } = await mod('config/GameConfig.js');

// --- Harnais -----------------------------------------------------------------
class FakeTarget {
  constructor() {
    this.handlers = new Map();
  }
  addEventListener(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type).add(fn);
  }
  removeEventListener(type, fn) {
    this.handlers.get(type)?.delete(fn);
  }
  dispatch(type, event = {}) {
    for (const fn of this.handlers.get(type) ?? []) fn(event);
  }
  key(code) {
    this.dispatch('keydown', { code, repeat: false, preventDefault: () => {} });
  }
}

/** Faux contexte 2D : Proxy qui absorbe tout et journalise les appels. */
function makeCtx() {
  const target = { calls: [] };
  return new Proxy(target, {
    get(t, prop) {
      if (prop === 'calls') return t.calls;
      if (typeof prop === 'symbol') return undefined;
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
        return () => ({ addColorStop() {} });
      }
      if (!(prop in t)) t[prop] = (...args) => { t.calls.push(['call', String(prop), args]); };
      return t[prop];
    },
    set(t, prop, value) {
      t.calls.push(['set', String(prop), value]);
      t[prop] = value;
      return true;
    },
  });
}

/** Faux AudioManager : journalise les SFX et la musique. */
function makeAudio() {
  return { sfx: [], bgm: [], playSfx(n) { this.sfx.push(n); }, playBgm(n) { this.bgm.push(n); }, stopBgm() { this.bgm.push('stop'); } };
}

/** Scène de combat avec un faux audio et des callbacks comptés. */
function makeFight({ audio = makeAudio(), onMatchEnd, onBack } = {}) {
  const target = new FakeTarget();
  const input = new Input(target);
  const ctx = makeCtx();
  const calls = { matchEnd: [], back: 0 };
  const scene = new FightScene(ctx, input, {
    ...(audio === null ? {} : { audio }),
    ...(onMatchEnd ? { onMatchEnd } : {}),
    ...(onBack ? { onBack } : {}),
  });
  return { scene, target, input, audio, ctx, calls };
}

/** Un pas de simulation, edges consommées comme dans la boucle du `Game`. */
function step(f, n = 1) {
  for (let i = 0; i < n; i++) {
    f.scene.update(TIMING.fixedDt);
    f.input.clearEdges();
  }
}

/** Passe en phase `fight` (franchit le gel d'intro). */
function toFight(f) {
  step(f, ROUND.introFreeze + 1);
}

const FULL_TIMER = ROUND.duration * TIMING.fixedStepHz;
/** Frames nécessaires au coup de P1 pour porter ses coups (startup + actifs). */
const KO_LANDING_FRAMES = 12;

// --- Tests ---------------------------------------------------------------------

// 1) Gel d'intro : timer figé pendant ROUND.introFreeze frames, puis décompte.
{
  const f = makeFight();
  f.scene.enter();
  eq('1a phase intro', f.scene.currentPhase, 'intro');
  eq('1b timer plein à l\'entrée', f.scene.timerFramesLeft, FULL_TIMER);
  eq('1c BGM fight_theme joué', f.audio.bgm, ['fight_theme']);
  step(f, ROUND.introFreeze);
  eq('1d timer figé pendant l\'intro', f.scene.timerFramesLeft, FULL_TIMER);
  step(f, 1);
  check('1e phase fight après l\'intro', f.scene.currentPhase === 'fight', f.scene.currentPhase);
  const t0 = f.scene.timerFramesLeft;
  step(f, 10);
  eq('1f timer décompte après l\'intro', f.scene.timerFramesLeft, t0 - 10);
}

// 2) K.O. forcé du joueur 2 : manche pour P1, SFX d'impact + ko.
{
  const f = makeFight();
  f.scene.enter();
  toFight(f);
  const [p1, p2] = f.scene.combatants;
  p2.x = p1.x + 60;
  p2.health = 1;
  f.target.key('KeyF'); // P1 punchHigh
  step(f, KO_LANDING_FRAMES);
  eq('2a manche P1', f.scene.winsScore, [1, 0]);
  eq('2b phase roundEnd', f.scene.currentPhase, 'roundEnd');
  check('2c SFX de ko joué', f.audio.sfx.includes('ko'), JSON.stringify(f.audio.sfx));
  check('2d SFX d\'impact joué (punch)', f.audio.sfx.some((s) => s.startsWith('punch_')), JSON.stringify(f.audio.sfx));
  // Enchaînement : roundEnd (HUD.koFrames) → intro → fight, timer remis à zéro.
  step(f, HUD_CFG.koFrames + ROUND.introFreeze + 1);
  check('2e round 2 en cours', f.scene.currentRound === 2 && f.scene.timerFramesLeft <= FULL_TIMER, `${f.scene.currentRound}/${f.scene.timerFramesLeft}`);
  eq('2f manches conservées', f.scene.winsScore, [1, 0]);
  eq('2g santé P2 restaurée', f.scene.combatants[1].health, FIGHTER.maxHealth);
}

// 3) Timer à 0 → fin de round (égalité de vie → aucun vainqueur, round suivant).
{
  const f = makeFight();
  f.scene.enter();
  toFight(f);
  step(f, FULL_TIMER);
  eq('3a timer à 0', f.scene.timerFramesLeft, 0);
  check('3b phase roundEnd', f.scene.currentPhase === 'roundEnd', f.scene.currentPhase);
  eq('3c aucune manche gagnée (égalité)', f.scene.winsScore, [0, 0]);
  eq('3d raison timeout', f.scene.lastResult, { winner: null, wins: [0, 0], reason: 'timeout' });
  step(f, HUD_CFG.koFrames + ROUND.introFreeze + 2);
  eq('3e round 2', f.scene.currentRound, 2);
}

// 4) Échap → onBack appelé une seule fois, scène gelée.
{
  const f = makeFight({ onBack: () => { f.calls.back++; } });
  f.scene.enter();
  toFight(f);
  f.target.key('Escape');
  step(f, 1);
  f.target.key('Escape');
  step(f, 5);
  eq('4a onBack appelé une fois', f.calls.back, 1);
  eq('4b timer gelé après Échap', f.scene.timerFramesLeft, FULL_TIMER - 1);
}

// 5) onMatchEnd exactement une fois quand roundsToWin est atteint.
{
  const f = makeFight({ onMatchEnd: (r) => { f.calls.matchEnd.push(r); }, onBack: () => { f.calls.back++; } });
  f.scene.enter();
  toFight(f);
  const koP2 = () => {
    const [p1, p2] = f.scene.combatants;
    p2.x = p1.x + 60;
    p2.health = 1;
    f.target.key('KeyF');
    step(f, KO_LANDING_FRAMES);
  };
  koP2();
  // Fin du round gelé (HUD.koFrames) + intro du round 2.
  step(f, HUD_CFG.koFrames + ROUND.introFreeze + 1);
  check('5a toujours en match', f.scene.currentPhase === 'fight', f.scene.currentPhase);
  koP2();
  eq('5b manches 2-0', f.scene.winsScore, [2, 0]);
  eq('5c phase matchEnd', f.scene.currentPhase, 'matchEnd');
  eq('5d onMatchEnd une fois', f.calls.matchEnd.length, 1);
  eq('5e résultat', f.calls.matchEnd[0], { winner: 'p1', wins: [2, 0], reason: 'ko' });
  step(f, FIGHT_SCENE.matchEndDelayFrames + 1);
  eq('5f onBack une fois après le délai', f.calls.back, 1);
  step(f, 10);
  eq('5g rien de plus', [f.calls.matchEnd.length, f.calls.back], [1, 1]);
}

// 6) Options absentes / audio null : aucun plantage.
{
  const target = new FakeTarget();
  const input = new Input(target);
  const scene = new FightScene(makeCtx(), input);
  scene.enter();
  for (let i = 0; i < 200; i++) {
    scene.update(TIMING.fixedDt);
    scene.render(0);
    input.clearEdges();
  }
  target.key('Escape');
  scene.update(TIMING.fixedDt);
  scene.exit();
  check('6a options absentes : pas d\'exception', true);
}

// 7) HUD.sync reçoit toujours la même référence d'état.
{
  const f = makeFight();
  const seen = [];
  const orig = HUD.prototype.sync;
  HUD.prototype.sync = function (s) { seen.push(s); return orig.call(this, s); };
  try {
    f.scene.enter();
    step(f, ROUND.introFreeze + 30);
    f.scene.render(0);
  } finally {
    HUD.prototype.sync = orig;
  }
  check('7a HUD.sync appelé', seen.length > 0, String(seen.length));
  check('7b même objet d\'état à chaque sync', seen.every((s) => s === seen[0]), `${seen.length} objets`);
}

// 8) 600 frames avec entrées aléatoires : aucune exception, rendu inclus.
{
  const f = makeFight();
  f.scene.enter();
  let threw = null;
  try {
    for (let i = 0; i < 600; i++) {
      if (i % 7 === 0) f.target.key('KeyF');
      if (i % 11 === 0) f.target.key('KeyR');
      if (i % 13 === 0) f.target.key('ArrowLeft');
      step(f, 1);
      f.scene.render(i / 2);
    }
  } catch (e) {
    threw = e;
  }
  check('8a 600 frames sans exception', threw === null, String(threw));
  check('8b rendu a émis des appels', f.ctx.calls.length > 0, String(f.ctx.calls.length));
}

console.log(failures === 0 ? '\nfight-scene : tous les tests passent' : `\nfight-scene : ${failures} échec(s)`);
rmSync(out, { recursive: true, force: true });
process.exit(failures === 0 ? 0 : 1);