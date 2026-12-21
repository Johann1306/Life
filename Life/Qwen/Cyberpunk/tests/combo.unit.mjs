/**
 * Test unitaire du système de combo (T-015) : src/combat/Combo.ts,
 * getComboFinisher (src/combat/MoveSet.ts) et l'intégration dans
 * src/combat/CombatSystem.ts (cancel chain HP1 → HP2 → HP3, compteur de combo,
 * drop par whiff / timeout / blocage).
 * Compile les modules TS en strict vers un dossier temporaire, les importe dans
 * Node, puis valide. Zéro framework : `node tests/combo.unit.mjs`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');
const out = mkdtempSync(join(tmpdir(), 'combo-unit-'));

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
    '--exactOptionalPropertyTypes', '--outDir', out, join(src, 'combat', 'CombatSystem.ts'),
  ], { stdio: 'pipe' });
  console.log('  OK   tsc --strict compile CombatSystem.ts');
} catch (e) {
  failures++;
  console.error('  FAIL tsc --strict compile CombatSystem.ts\n' + String(e.stderr ?? e));
}

writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');
const { CombatSystem } = await import(pathToFileURL(join(out, 'combat', 'CombatSystem.js')).href);
const { ComboTracker } = await import(pathToFileURL(join(out, 'combat', 'Combo.js')).href);
const { Fighter, NEUTRAL_INPUT } = await import(pathToFileURL(join(out, 'entities', 'Fighter.js')).href);
const { MOVES, getComboFinisher } = await import(pathToFileURL(join(out, 'combat', 'MoveSet.js')).href);
const { COMBO, FIGHTER, PHYSICS } = await import(pathToFileURL(join(out, 'config', 'GameConfig.js')).href);

// --- Utilitaires -----------------------------------------------------------
const input = (patch = {}) => ({ ...NEUTRAL_INPUT, ...patch });
const GAP = PHYSICS.pushOutDistance; // 60 px : distance de combat rapprochée.
const CENTER = 600;

/** Couple de combattants espacés de `gap`, avec capture des événements. */
function makePair(gap = GAP) {
  const a = new Fighter('p1', CENTER, 1);
  const b = new Fighter('p2', CENTER + gap, -1);
  const cs = new CombatSystem([a, b]);
  const hits = [];
  const kos = [];
  cs.onHit((e) => hits.push(e));
  cs.onKO((f) => kos.push(f));
  return { a, b, cs, hits, kos };
}

// 2) ComboTracker : compteur, fenêtre de cancel, timeout, reset.
{
  const t = new ComboTracker();
  eq('tracker : count initial 0', t.count, 0);
  t.onHit();
  t.onHit();
  eq('tracker : onHit incrémente', t.count, 2);
  t.onDrop();
  eq('tracker : onDrop remet à 0', t.count, 0);
  t.onHit();
  t.reset();
  eq('tracker : reset remet à 0', t.count, 0);

  const move = MOVES.HP1; // startup 10, active 4 (heavy).
  const lo = move.startup; // 10 : première frame annulable.
  const hi = move.startup + move.active + COMBO.cancelRecoveryFrames; // 20 : borne haute exclue.
  check('canCancel : avant startup refusé', !t.canCancel(move, lo - 1));
  check('canCancel : frame startup accepté', t.canCancel(move, lo));
  check('canCancel : startup+active+cancelRecoveryFrames-1 accepté', t.canCancel(move, hi - 1));
  check('canCancel : startup+active+cancelRecoveryFrames refusé', !t.canCancel(move, hi));

  // Timeout : COMBO.comboTimeout frames sans impact → drop.
  const t2 = new ComboTracker();
  t2.onHit();
  for (let i = 0; i < COMBO.comboTimeout - 1; i++) t2.update();
  eq('tracker : timeout pas encore atteint', t2.count, 1);
  t2.update();
  eq('tracker : timeout atteint → drop', t2.count, 0);
  for (let i = 0; i < 10; i++) t2.update();
  eq('tracker : update no-op à 0', t2.count, 0);
}

// 3) getComboFinisher : variante A = table, variante B = dérivé mémorisé.
{
  check('finisher A : MOVES.HP3A identique', getComboFinisher('HP3A', 'A') === MOVES.HP3A);
  const b = getComboFinisher('HP3A', 'B');
  check('finisher B : hitstun == COMBO.groundHitstun', b.hitstun === COMBO.groundHitstun, `hitstun=${b.hitstun}`);
  check('finisher B : hitstun < launcher', b.hitstun < MOVES.HP3A.hitstun);
  check('finisher B : knockback nul', b.knockback.x === 0 && b.knockback.y === 0);
  check('finisher B : id HP3B', b.id === 'HP3B');
  check('finisher B : mémorisé (même objet)', getComboFinisher('HP3A', 'B') === b);
  check('finisher B : figé', Object.isFrozen(b) && Object.isFrozen(b.knockback));
  check('finisher B : MOVES.HP3A non muté', MOVES.HP3A.hitstun !== COMBO.groundHitstun || MOVES.HP3A.knockback.y !== 0);
  const lb = getComboFinisher('LP3A', 'B');
  check('finisher B : light aussi dérivé (LP3B)', lb.id === 'LP3B' && lb.hitstun === COMBO.groundHitstun);
  check('finisher A : LP3A identique', getComboFinisher('LP3A', 'A') === MOVES.LP3A);
}

// 4) Chaîne complète HP1 → HP2 → HP3B (sans direction avant) ; compteur 1→2→3,
//    puis timeout → 0.
{
  const { a, b, cs, hits } = makePair();
  // Driver réactif : appui initial (n=1) puis appui (front montant) dès que la
  // frame courante du move en cours vaut `startup` — dans la fenêtre de cancel
  // et après le premier impact du move. Knockback → on replace la victime.
  for (let n = 1; n <= 70; n++) {
    const rec = cs.attackOf(a);
    const press = n === 1 || (a.state === 'ATTACK' && rec.move !== null && rec.frame === MOVES.HP1.startup);
    b.x = CENTER + GAP;
    cs.step([input({ punchHigh: press }), input()]);
  }
  eq('chaîne : 3 impacts', hits.length, 3);
  if (hits.length === 3) {
    check('chaîne : moves enchaînés HP1, HP2, HP3B', hits[0].move === MOVES.HP1 && hits[1].move === MOVES.HP2 && hits[2].move.id === 'HP3B');
    check('chaîne : finisher B = move dérivé (hitstun COMBO.groundHitstun)', hits[2].move.hitstun === COMBO.groundHitstun);
    check('chaîne : finisher B knockback nul', hits[2].move.knockback.x === 0 && hits[2].move.knockback.y === 0);
    eq('chaîne : dégâts cumulés', b.health, FIGHTER.maxHealth - (MOVES.HP1.damage + MOVES.HP2.damage + hits[2].move.damage));
  }
  eq('chaîne : compteur == 3', cs.comboCountOf(a), 3);
  eq('chaîne : compteur victime == 0', cs.comboCountOf(b), 0);
  // Timeout : plus d'impact pendant COMBO.comboTimeout frames → drop.
  eq('timeout : compteur == 3 juste après la chaîne', cs.comboCountOf(a), 3);
  for (let i = 0; i < COMBO.comboTimeout; i++) cs.step([input(), input()]);
  eq('timeout : compteur retombe à 0', cs.comboCountOf(a), 0);
}

// 5) Variante A (direction avant relative) : finisher launcher HP3A.
{
  const { a, b, cs, hits } = makePair();
  for (let n = 1; n <= 70; n++) {
    const rec = cs.attackOf(a);
    const press = n === 1 || (a.state === 'ATTACK' && rec.move !== null && rec.frame === MOVES.HP1.startup);
    b.x = CENTER + GAP;
    cs.step([input({ punchHigh: press, moveRight: true }), input()]);
  }
  eq('variante A : 3 impacts', hits.length, 3);
  if (hits.length === 3) {
    check('variante A : finisher = HP3A (launcher)', hits[2].move === MOVES.HP3A);
    check('variante A : launcher projette (knockback y != 0)', hits[2].move.knockback.y !== 0);
  }
  eq('variante A : compteur == 3', cs.comboCountOf(a), 3);
}

// 6) Blocage : aucun impact → compteur reste à 0.
{
  const { a, b, cs, hits } = makePair();
  for (let n = 1; n <= 90; n++) {
    const rec = cs.attackOf(a);
    const press = n === 1 || (a.state === 'ATTACK' && rec.move !== null && rec.frame === MOVES.HP1.startup);
    b.x = CENTER + GAP;
    cs.step([input({ punchHigh: press }), input({ blockHigh: true })]);
  }
  check('blocage : impacts bloqués', hits.length > 0 && hits.every((e) => e.blocked));
  eq('blocage : compteur == 0', cs.comboCountOf(a), 0);
}

// 7) Whiff : un coup dans le vide fait retomber le compteur à 0.
{
  const { a, b, cs, hits } = makePair();
  // Premier coup porté (compteur 1), puis on éloigne la victime et on rejoue :
  // le move whiffe → drop à l'expiration du record d'attaque.
  let pressed = false;
  for (let n = 1; n <= 40; n++) {
    b.x = CENTER + GAP;
    cs.step([input({ punchHigh: n === 1 }), input()]);
    pressed = true;
  }
  eq('whiff : premier impact porté', hits.length, 1);
  eq('whiff : compteur == 1', cs.comboCountOf(a), 1);
  b.x = CENTER + 400; // hors de portée.
  for (let n = 1; n <= 40; n++) cs.step([input({ punchHigh: n === 2 }), input()]);
  eq('whiff : aucun nouvel impact', hits.length, 1);
  eq('whiff : compteur retombe à 0', cs.comboCountOf(a), 0);
  void pressed;
}

// 8) reset() : compteur remis à 0.
{
  const { a, b, cs, hits } = makePair();
  for (let n = 1; n <= 40; n++) {
    b.x = CENTER + GAP;
    cs.step([input({ punchHigh: n === 1 }), input()]);
  }
  eq('reset avant : compteur == 1', cs.comboCountOf(a), 1);
  cs.reset();
  eq('reset : compteur == 0', cs.comboCountOf(a), 0);
  eq('reset : santé restaurée', [a.health, b.health], [FIGHTER.maxHealth, FIGHTER.maxHealth]);
}

console.log(failures === 0 ? 'combo.unit : OK' : `combo.unit : ${failures} échec(s)`);
rmSync(out, { recursive: true, force: true });
process.exit(failures === 0 ? 0 : 1);