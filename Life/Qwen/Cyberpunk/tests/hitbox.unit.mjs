/**
 * Test unitaire de src/combat/Hitbox.ts (T-013).
 * Compile les modules TS en strict vers un dossier temporaire, les importe dans
 * Node, puis valide : miroir X selon le facing (y inchangé), isActiveFrame
 * (fenêtre [startup, startup+active)), getActiveHitbox (null en startup /
 * recovery / pas de move, Box correct en frames actives), checkHit (high →
 * head/torso, low → legs uniquement, sans chevauchement → null), overlaps
 * (bords qui se touchent = pas de chevauchement) et buildHurtboxSet via HITBOX.
 * Zéro framework : `node tests/hitbox.unit.mjs`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');
const out = mkdtempSync(join(tmpdir(), 'hitbox-unit-'));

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
    '--exactOptionalPropertyTypes', '--outDir', out, join(src, 'combat', 'Hitbox.ts'), join(src, 'combat', 'MoveSet.ts'),
  ], { stdio: 'pipe' });
  console.log('  OK   tsc --strict compile Hitbox.ts');
} catch (e) {
  failures++;
  console.error('  FAIL tsc --strict compile Hitbox.ts\n' + String(e.stderr ?? e));
}

writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');
const H = await import(pathToFileURL(join(out, 'combat', 'Hitbox.js')).href);
const { MOVES } = await import(pathToFileURL(join(out, 'combat', 'MoveSet.js')).href);
const { HITBOX } = await import(pathToFileURL(join(out, 'config', 'GameConfig.js')).href);

// 2) Miroir X selon le facing, y inchangé.
const spec = { x: HITBOX.bodyWidth / 2, y: -HITBOX.bodyHeight, w: HITBOX.heavyReach, h: HITBOX.attackHeight };
const right = H.specToWorld(spec, { x: 100, y: 400, facing: 1 });
const left = H.specToWorld(spec, { x: 100, y: 400, facing: -1 });
eq('specToWorld facing=1 : bord gauche = x + spec.x', right, { x: 120, y: 280, w: 100, h: 50 });
eq('specToWorld facing=-1 : bord droit = x - spec.x', left, { x: -20, y: 280, w: 100, h: 50 });
check('miroir : bords opposés symétriques autour de x', left.x + left.w === 2 * 100 - (spec.x + spec.w) && right.x === 100 + spec.x);
check('y identique quel que soit le facing', right.y === left.y && right.h === left.h);
check('w identique quel que soit le facing', right.w === left.w);

// 3) isActiveFrame : fenêtre semi-ouverte [startup, startup+active).
const hp1 = MOVES.HP1; // heavy : startup 10, active 4
const lp1 = MOVES.LP1; // light : startup 4, active 2
check('isActiveFrame : move null → false', H.isActiveFrame({ move: null, frame: 0 }) === false);
check('isActiveFrame : frame < startup → false', H.isActiveFrame({ move: hp1, frame: hp1.startup - 1 }) === false);
check('isActiveFrame : frame = startup → true', H.isActiveFrame({ move: hp1, frame: hp1.startup }) === true);
check('isActiveFrame : dernière frame active → true', H.isActiveFrame({ move: hp1, frame: hp1.startup + hp1.active - 1 }) === true);
check('isActiveFrame : frame = startup+active → false', H.isActiveFrame({ move: hp1, frame: hp1.startup + hp1.active }) === false);
check('isActiveFrame : frame négative → false', H.isActiveFrame({ move: lp1, frame: -1 }) === false);

// 4) getActiveHitbox : null pendant startup/recovery/pas de move ; Box correct en actif.
const srcOf = (move, frame, x, y, facing) => ({ x, y, facing, attack: { move, frame } });
check('getActiveHitbox : pas de move → null', H.getActiveHitbox(srcOf(null, 0, 100, 400, 1)) === null);
check('getActiveHitbox : startup → null', H.getActiveHitbox(srcOf(hp1, hp1.startup - 1, 100, 400, 1)) === null);
check('getActiveHitbox : recovery → null', H.getActiveHitbox(srcOf(hp1, hp1.startup + hp1.active, 100, 400, 1)) === null);
check('getActiveHitbox : frame 0 d\'un move long → null', H.getActiveHitbox(srcOf(hp1, 0, 100, 400, 1)) === null);
eq('getActiveHitbox : frame active, facing 1', H.getActiveHitbox(srcOf(hp1, hp1.startup, 100, 400, 1)),
  { x: 100 + hp1.hitbox.x, y: 400 + hp1.hitbox.y, w: hp1.hitbox.w, h: hp1.hitbox.h });
eq('getActiveHitbox : frame active, facing -1', H.getActiveHitbox(srcOf(hp1, hp1.startup + 1, 100, 400, -1)),
  { x: 100 - hp1.hitbox.x - hp1.hitbox.w, y: 400 + hp1.hitbox.y, w: hp1.hitbox.w, h: hp1.hitbox.h });

// 5) buildHurtboxSet : zones selon HITBOX, centrées sur x.
const feetY = 400;
const hb = H.buildHurtboxSet(300, feetY, 1);
eq('hurtbox head', hb.head, { x: 300 - HITBOX.bodyWidth / 2, y: feetY - HITBOX.bodyHeight - 2 * HITBOX.headRadius, w: HITBOX.bodyWidth, h: 2 * HITBOX.headRadius });
eq('hurtbox torso', hb.torso, { x: 300 - HITBOX.bodyWidth / 2, y: feetY - HITBOX.bodyHeight, w: HITBOX.bodyWidth, h: HITBOX.bodyHeight - HITBOX.attackHeight });
eq('hurtbox legs', hb.legs, { x: 300 - HITBOX.bodyWidth / 2, y: feetY - HITBOX.attackHeight, w: HITBOX.bodyWidth, h: HITBOX.attackHeight });
check('hurtbox indépendant du facing (symétrique)', JSON.stringify(H.buildHurtboxSet(300, feetY, -1)) === JSON.stringify(hb));
check('zones contiguës et complètes (head haut → pieds)', hb.head.y + hb.head.h === hb.torso.y && hb.torso.y + hb.torso.h === hb.legs.y && hb.legs.y + hb.legs.h === feetY);

// 6) checkHit : niveau high → head/torso ; low → legs ; sans chevauchement → null.
const box = (x, y, w, h) => ({ x, y, w, h });
const at = (b, y, h) => box(b.x, y, b.w, h);
check('checkHit high sur tête → head', H.checkHit(at(hb.head, hb.head.y, hb.head.h), hb, 'high') === 'head');
check('checkHit high sur torse → torso', H.checkHit(at(hb.torso, hb.torso.y, hb.torso.h), hb, 'high') === 'torso');
check('checkHit low sur jambes → legs', H.checkHit(at(hb.legs, hb.legs.y, hb.legs.h), hb, 'low') === 'legs');
check('checkHit low sur tête → null', H.checkHit(at(hb.head, hb.head.y, hb.head.h), hb, 'low') === null);
check('checkHit low sur torse → null', H.checkHit(at(hb.torso, hb.torso.y, hb.torso.h), hb, 'low') === null);
check('checkHit high sur jambes → null', H.checkHit(at(hb.legs, hb.legs.y, hb.legs.h), hb, 'high') === null);
check('checkHit sans chevauchement (loin) → null', H.checkHit(box(900, 100, 10, 10), hb, 'high') === null);
check('checkHit sans chevauchement (loin, low) → null', H.checkHit(box(900, 380, 10, 10), hb, 'low') === null);
// Hitbox haute recouvrant tête + torse → head en priorité (ordre head, torso, legs).
check('checkHit high chevauchant tête et torse → head (priorité)',
  H.checkHit(box(hb.head.x, hb.head.y + 2, hb.head.w, hb.head.h + 20), hb, 'high') === 'head');
// Hitbox basse traversant jambes + torse, niveau low → legs.
check('checkHit low chevauchant jambes et torse → legs',
  H.checkHit(box(hb.legs.x, hb.torso.y + 10, hb.legs.w, hb.torso.h + 5), hb, 'low') === 'legs');

// 7) overlaps : chevauchement, séparés, bords qui se touchent.
check('overlaps : chevauchement partiel', H.overlaps(box(0, 0, 10, 10), box(5, 5, 10, 10)) === true);
check('overlaps : inclusion', H.overlaps(box(0, 0, 100, 100), box(10, 10, 5, 5)) === true);
check('overlaps : séparés en x', H.overlaps(box(0, 0, 10, 10), box(20, 0, 10, 10)) === false);
check('overlaps : séparés en y', H.overlaps(box(0, 0, 10, 10), box(0, 20, 10, 10)) === false);
check('overlaps : bords x qui se touchent → false', H.overlaps(box(0, 0, 10, 10), box(10, 0, 10, 10)) === false);
check('overlaps : bords y qui se touchent → false', H.overlaps(box(0, 0, 10, 10), box(0, 10, 10, 10)) === false);
check('overlaps : boxes vides → false', H.overlaps(box(0, 0, 0, 0), box(0, 0, 10, 10)) === false);

// 8) Cohérence gameplay : un coup low d'un fighter à droite ne touche pas la tête d'un
// fighter à gauche (miroir), et un coup high le touche bien.
const a = { x: 200, y: 400, facing: 1 };
const bHb = H.buildHurtboxSet(200 + HITBOX.lightReach, 400, -1); // centre : 200 + portée légère
const lowAtk = MOVES.LP1; // level low
const highAtk = MOVES.HP1; // level high
const lowSrc = { ...a, attack: { move: lowAtk, frame: lowAtk.startup } };
const hitLow = H.checkHit(H.getActiveHitbox(lowSrc), bHb, lowAtk.level);
check('LP1 (low) en portée → legs', hitLow === 'legs', String(hitLow));
const far = { x: a.x + 1000, y: 400, facing: 1 };
check('LP1 hors de portée → null', H.checkHit(H.getActiveHitbox({ ...far, attack: { move: lowAtk, frame: lowAtk.startup } }), bHb, 'low') === null);
check('HP1 (high) en portée → head ou torso', ['head', 'torso'].includes(H.checkHit(H.getActiveHitbox({ ...a, attack: { move: highAtk, frame: highAtk.startup } }), bHb, highAtk.level)));
check('rush hitbox active après STATE_TIMING frames', H.isActiveFrame({ move: MOVES.rush, frame: MOVES.rush.startup }) === true);

// 9) Bandes réelles des MOVES : HP1 (high) couvre la tête (+ torse) ; LK1 (low) couvre les jambes.
const feet = 400;
const victim = H.buildHurtboxSet(300, feet, -1);
const attackerX = 300 - HITBOX.lightReach; // à portée de toutes les bandes testées
const band = (move) => H.getActiveHitbox({ x: attackerX, y: feet, facing: 1, attack: { move, frame: move.startup } });
const hp1Band = band(MOVES.HP1);
const lk1Band = band(MOVES.LK1);
check('HP1 : niveau high', MOVES.HP1.level === 'high');
check('LK1 : niveau low', MOVES.LK1.level === 'low');
check('HP1 : bande haute part au-dessus de la tête (y <= head.y)', hp1Band.y <= victim.head.y, `${hp1Band.y} > ${victim.head.y}`);
check('HP1 : chevauche la hurtbox head (overlaps strict)', H.overlaps(hp1Band, victim.head));
check('HP1 : chevauche aussi la hurtbox torso', H.overlaps(hp1Band, victim.torso));
check('HP1 : ne chevauche pas les jambes', !H.overlaps(hp1Band, victim.legs));
check('checkHit HP1 (high) → head', H.checkHit(hp1Band, victim, MOVES.HP1.level) === 'head');
check('LK1 : bande = [feet-attackHeight, feet]', lk1Band.y === feet - HITBOX.attackHeight && lk1Band.h === HITBOX.attackHeight);
check('LK1 : chevauche la hurtbox legs uniquement', H.overlaps(lk1Band, victim.legs) && !H.overlaps(lk1Band, victim.head));
check('checkHit LK1 (low) → legs', H.checkHit(lk1Band, victim, MOVES.LK1.level) === 'legs');
// checkHit high sur une géométrie chevauchant la tête → head (indépendant des MOVES).
const headOverlapBox = box(victim.head.x + 5, victim.head.y + victim.head.h - 5, 10, 10);
check('checkHit high, box chevauchant head → head', H.checkHit(headOverlapBox, victim, 'high') === 'head');

console.log(failures === 0 ? 'hitbox.unit : OK' : `hitbox.unit : ${failures} échec(s)`);
rmSync(out, { recursive: true, force: true });
process.exit(failures === 0 ? 0 : 1);