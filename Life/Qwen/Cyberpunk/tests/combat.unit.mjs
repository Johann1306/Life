/**
 * Test unitaire de src/combat/CombatSystem.ts (T-014).
 * Compile les modules TS en strict vers un dossier temporaire, les importe dans
 * Node, puis valide : coup porteur à distance (dégâts, HITSTUN, knockback
 * éloignant, hitstop gelant exactement `move.hitstop` frames, événement
 * blocked:false), blocage correct (chip 20 %, BLOCKSTUN, pas d'hitstun,
 * blocked:true), blocage incorrect / coup bas contre garde haute (dégâts
 * pleins), hors de portée (aucun coup), absence de double comptage dans un
 * même move, KO (onKO une seule fois) et auto-dommages du rush.
 * Zéro framework : `node tests/combat.unit.mjs`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');
const out = mkdtempSync(join(tmpdir(), 'combat-unit-'));

let failures = 0;
const check = (name, cond, detail = '') => {
  if (cond) {
    console.log(`  OK   ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  };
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
const { Fighter, NEUTRAL_INPUT } = await import(pathToFileURL(join(out, 'entities', 'Fighter.js')).href);
const { MOVES } = await import(pathToFileURL(join(out, 'combat', 'MoveSet.js')).href);
const { FIGHTER, PHYSICS } = await import(pathToFileURL(join(out, 'config', 'GameConfig.js')).href);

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

/**
 * Pousse des entrées jusqu'à qu'un événement d'impact survienne (ou `max` frames).
 * @returns nombre de frames simulées (0 si aucun impact).
 */
function stepUntilHit(pair, ia, ib, max = 90) {
  for (let n = 1; n <= max; n++) {
    pair.cs.step([ia(), ib()]);
    if (pair.hits.length > 0) return n;
  }
  return 0;
}

// 2) Coup porteur à distance fermée.
{
  const { a, b, cs, hits } = makePair();
  const move = MOVES.HP1;
  const n = stepUntilHit(
    { a, b, cs, hits, kos: [] },
    () => input({ punchHigh: true }),
    () => input(),
  );
  check('HP1 : impact à distance fermée', n > 0 && hits.length === 1, `hits=${hits.length}`);
  const e = hits[0];
  check('événement : blocked=false, zone head/torso, move HP1', e.blocked === false && (e.zone === 'head' || e.zone === 'torso') && e.move === move);
  eq('victime : santé -= damage', b.health, FIGHTER.maxHealth - move.damage);
  check('victime : knockback éloigne (vx > 0, poussée à droite)', b.vx > 0, `vx=${b.vx}`);
  eq('hitstop == move.hitstop', cs.hitstop, move.hitstop);
  // Gel complet pendant exactement move.hitstop frames (chaque step pendant le
  // hitstop décrémente et retourne sans update).
  const bx = b.x;
  const ax = a.x;
  for (let i = 0; i < move.hitstop; i++) cs.step([input(), input()]);
  check(`hitstop : ${move.hitstop} frames de gel (positions inchangées)`, b.x === bx && a.x === ax && hits.length === 1);
  // setState est différé : l'état HITSTUN devient courant à la première update,
  // qui est la frame suivant la fin du hitstop.
  cs.step([input(), input()]);
  check('victime : état HITSTUN', b.state === 'HITSTUN', b.state);
  check('hitstop expiré : la victime bouge', b.x !== bx);
}

// 3) Blocage correct (garde haute contre coup haut).
{
  const { a, b, cs, hits } = makePair();
  const move = MOVES.HP1;
  stepUntilHit(
    { a, b, cs, hits, kos: [] },
    () => input({ punchHigh: true }),
    () => input({ blockHigh: true }),
  );
  check('blocage : un seul impact', hits.length === 1);
  const e = hits[0];
  check('événement : blocked=true', e.blocked === true);
  eq('chip = 20 % des dégâts', b.health, FIGHTER.maxHealth - move.chip);
  check('chip correspond à move.chip', e.damage === move.chip && move.chip === move.damage * FIGHTER.chipMultiplier);
  eq('blocage : pas de hitstop', cs.hitstop, 0);
  cs.step([input(), input()]);
  check('victime : BLOCKSTUN, pas d\'HITSTUN', b.state === 'BLOCKSTUN', b.state);
  for (let i = 0; i < move.blockstun; i++) cs.step([input(), input()]);
  check('blockstun expiré : retour à IDLE', b.state === 'IDLE', b.state);
}

// 4) Blocage incorrect (garde basse contre coup haut) → dégâts pleins.
{
  const { a, b, cs, hits } = makePair();
  const move = MOVES.HP1;
  stepUntilHit(
    { a, b, cs, hits, kos: [] },
    () => input({ punchHigh: true }),
    () => input({ blockLow: true }),
  );
  check('mauvais bloc : impact', hits.length === 1);
  eq('mauvais bloc : dégâts pleins', b.health, FIGHTER.maxHealth - move.damage);
  for (let i = 0; i < move.hitstop + 1; i++) cs.step([input(), input()]);
  check('mauvais bloc : HITSTUN', b.state === 'HITSTUN', b.state);
  check('mauvais bloc : blocked=false', hits[0].blocked === false);
}

// 5) Coup bas contre garde haute → dégâts pleins.
{
  const { a, b, cs, hits } = makePair();
  const move = MOVES.LP1;
  stepUntilHit(
    { a, b, cs, hits, kos: [] },
    () => input({ punchLow: true }),
    () => input({ blockHigh: true }),
  );
  check('coup bas : impact', hits.length === 1);
  eq('coup bas vs garde haute : dégâts pleins', b.health, FIGHTER.maxHealth - move.damage);
  check('coup bas : zone legs', hits[0].zone === 'legs', hits[0].zone);
  check('coup bas : blocked=false', hits[0].blocked === false);
}

// 6) Hors de portée → aucun impact.
{
  const { a, b, cs, hits } = makePair(400);
  for (let i = 0; i < 90; i++) cs.step([input({ punchHigh: true, kickHigh: true }), input()]);
  check('hors de portée : aucun impact', hits.length === 0, `hits=${hits.length}`);
  eq('hors de portée : santé intacte', b.health, FIGHTER.maxHealth);
  check('hors de portée : attaquant en ATTACK puis IDLE', a.state === 'IDLE' || a.state === 'WALK', a.state);
}

// 7) Pas de double comptage dans un même move.
{
  const { a, b, cs, hits } = makePair();
  // Entrée tenue : un seul front montant → un seul move → un seul impact.
  for (let i = 0; i < 60; i++) cs.step([input({ punchHigh: true }), input()]);
  check('move tenu : un seul impact', hits.length === 1, `hits=${hits.length}`);
}

// 8) KO après assez de coups ; onKO une seule fois.
{
  const { a, b, cs, hits, kos } = makePair();
  const move = MOVES.HP1;
  const total = move.startup + move.active + move.recovery;
  let presses = 0;
  for (let i = 0; i < 40 && b.state !== 'KO'; i++) {
    // Alternance appui / relâche : chaque front montant déclenche un move.
    const held = i % 2 === 0;
    if (held) presses++;
    // Le knockback éloignerait la victime : on la remet en portée.
    b.x = CENTER + GAP;
    cs.step([input({ punchHigh: held }), input()]);
    // Laisse l'attaque se terminer avant le prochain front montant.
    for (let k = 0; k < total; k++) cs.step([input(), input()]);
  }
  eq('KO : santé à 0', b.health, 0);
  check('KO : état KO', b.state === 'KO', b.state);
  eq('KO : onKO déclenché une seule fois', kos.length, 1);
  check('KO : le combattant KO est la victime', kos[0] === b);
  check('KO : plusieurs impacts cumulés', hits.length >= Math.ceil(FIGHTER.maxHealth / move.damage), `hits=${hits.length}`);
  check('KO : attaquant intact', a.health === FIGHTER.maxHealth);
}

// 9) Rush : auto-dommages de l'attaquant sur coup confirmé.
{
  const { a, b, cs, hits } = makePair(90);
  const move = MOVES.rush;
  stepUntilHit(
    { a, b, cs, hits, kos: [] },
    () => input({ rush: true }),
    () => input(),
  );
  check('rush : impact', hits.length === 1, `hits=${hits.length}`);
  if (hits.length === 1) {
    check('rush : blocked=false, zone legs (niveau low)', hits[0].blocked === false && hits[0].zone === 'legs');
    eq('rush : auto-dommages infligés à l\'attaquant', a.health, FIGHTER.maxHealth - move.selfDamage);
    eq('rush : dégâts pleins à la victime', b.health, FIGHTER.maxHealth - move.damage);
  }
}

// 10) reset() remet le round.
{
  const { a, b, cs, hits, kos } = makePair();
  stepUntilHit(
    { a, b, cs, hits, kos: [] },
    () => input({ punchHigh: true }),
    () => input(),
  );
  cs.reset();
  eq('reset : santé restaurée', [a.health, b.health], [FIGHTER.maxHealth, FIGHTER.maxHealth]);
  eq('reset : plus d\'attaque en cours', [cs.attackOf(a).move, cs.attackOf(b).move], [null, null]);
  eq('reset : hitstop à 0', cs.hitstop, 0);
  check('reset : états IDLE', a.state === 'IDLE' && b.state === 'IDLE');
}

console.log(failures === 0 ? 'combat.unit : OK' : `combat.unit : ${failures} échec(s)`);
rmSync(out, { recursive: true, force: true });
process.exit(failures === 0 ? 0 : 1);