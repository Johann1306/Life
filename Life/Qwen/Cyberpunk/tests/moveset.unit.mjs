/**
 * Test unitaire de src/combat/MoveSet.ts (T-012).
 * Compile les modules TS en strict vers un dossier temporaire, les importe dans
 * Node, puis valide : 18 moves avec l'ensemble d'ids attendu, bornes de
 * timings, dégâts/hitbox positifs, table de chaînes, launchers (3A), rush
 * (selfDamage + invulnFrames), chip = damage * chipMultiplier, immuabilité.
 * Zéro framework : `node tests/moveset.unit.mjs`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');
const out = mkdtempSync(join(tmpdir(), 'moveset-unit-'));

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
    '--exactOptionalPropertyTypes', '--outDir', out, join(src, 'combat', 'MoveSet.ts'),
  ], { stdio: 'pipe' });
  console.log('  OK   tsc --strict compile MoveSet.ts');
} catch (e) {
  failures++;
  console.error('  FAIL tsc --strict compile MoveSet.ts\n' + String(e.stderr ?? e));
}

writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');
const { MOVES, MOVE_IDS, getMove, isChainable, makeMove } = await import(
  pathToFileURL(join(out, 'combat', 'MoveSet.js')).href
);
const { FIGHTER, HITBOX, STATE_TIMING, TIMING, MOVE_DAMAGE, DAMAGE } = await import(
  pathToFileURL(join(out, 'config', 'GameConfig.js')).href
);

const EXPECTED_IDS = [
  'HP1', 'HP2', 'HP3A', 'HP3B',
  'LP1', 'LP2', 'LP3A', 'LP3B',
  'HK1', 'HK2', 'HK3A', 'HK3B',
  'LK1', 'LK2', 'LK3A', 'LK3B',
  'special', 'rush',
];
const CHAINS = {
  HP: [['HP2'], ['HP3A', 'HP3B']],
  LP: [['LP2'], ['LP3A', 'LP3B']],
  HK: [['HK2'], ['HK3A', 'HK3B']],
  LK: [['LK2'], ['LK3A', 'LK3B']],
};

// --- 2. Ensemble des ids ----------------------------------------------------
{
  check('18 moves', MOVE_IDS.length === 18 && Object.keys(MOVES).length === 18);
  const set = new Set(MOVE_IDS);
  check('ensemble d\'ids exact', EXPECTED_IDS.every((id) => set.has(id)) && [...set].every((id) => EXPECTED_IDS.includes(id)));
  check('MOVE_IDS === clés de MOVES', MOVE_IDS.every((id) => MOVES[id] && MOVES[id].id === id));
  check('getMove(id) === MOVES[id]', MOVE_IDS.every((id) => getMove(id) === MOVES[id]));
}

// --- 3. Timings, dégâts, hitbox --------------------------------------------
for (const id of EXPECTED_IDS) {
  const m = MOVES[id];
  const fam = ['HP', 'HK'].some((p) => id.startsWith(p)) ? 'heavy' : (['LP', 'LK'].some((p) => id.startsWith(p)) ? 'light' : null);
  check(`${id} startup ∈ [4,10]`, m.startup >= 4 && m.startup <= 10, String(m.startup));
  check(`${id} active ∈ [2,4]`, m.active >= 2 && m.active <= 4, String(m.active));
  check(`${id} recovery ∈ [8,16]`, m.recovery >= 8 && m.recovery <= 16, String(m.recovery));
  check(`${id} damage > 0`, m.damage > 0, String(m.damage));
  check(`${id} hitbox w/h > 0`, m.hitbox.w > 0 && m.hitbox.h > 0);
  check(`${id} hitbox bord avant = bodyWidth/2`, m.hitbox.x === HITBOX.bodyWidth / 2);
  // Bande haute : couvre tête + torse (y = -(bodyHeight + headroom), h = bodyHeight + headroom - attackHeight) ;
  // bande basse : [feet - attackHeight, feet].
  const expectH = m.level === 'high' ? HITBOX.bodyHeight + HITBOX.highBandHeadroom - HITBOX.attackHeight : HITBOX.attackHeight;
  const expectY = m.level === 'high' ? -(HITBOX.bodyHeight + HITBOX.highBandHeadroom) : -HITBOX.attackHeight;
  check(`${id} hitbox h/bande selon level`, m.hitbox.h === expectH && m.hitbox.y === expectY, `${m.hitbox.y},${m.hitbox.h}`);
  check(`${id} chip = damage * chipMultiplier`, m.chip === m.damage * FIGHTER.chipMultiplier);
  check(`${id} blockstun = base * multiplier`, m.blockstun === STATE_TIMING.blockstunBase * STATE_TIMING.blockstunMultiplier);
  check(`${id} hitstop ∈ TIMING.hitstop`, m.hitstop >= TIMING.hitstop[0] && m.hitstop <= TIMING.hitstop[1]);
  check(`${id} knockback défini`, Number.isFinite(m.knockback.x) && Number.isFinite(m.knockback.y));
  check(`${id} cancelInto valide`, Array.isArray(m.cancelInto) && m.cancelInto.every((t) => EXPECTED_IDS.includes(t)));
  check(`${id} animation + sfx non vides`, typeof m.animation === 'string' && m.animation.length > 0 && typeof m.sfx === 'string' && m.sfx.length > 0);
  check(`${id} level high|low`, m.level === 'high' || m.level === 'low');
  if (fam) {
    check(`${id} dégâts famille ${fam}`, m.damage === MOVE_DAMAGE[fam]);
    check('DAMAGE.special > DAMAGE.heavy (T-026)', DAMAGE.special > DAMAGE.heavy, `${DAMAGE.special} <= ${DAMAGE.heavy}`);
    check(`${id} portée ${fam}`, m.hitbox.w === (fam === 'heavy' ? HITBOX.heavyReach : HITBOX.lightReach));
    check(`${id} timings ${fam}`, m.startup === (fam === 'heavy' ? 10 : 4) && m.recovery === (fam === 'heavy' ? 16 : 8));
  }
}

// --- 4. Chaînes -------------------------------------------------------------
for (const [prefix, [first, second]] of Object.entries(CHAINS)) {
  for (const [suffix, expect] of [['1', first], ['2', second]]) {
    const from = prefix + suffix;
    check(`${from} cancelInto = ${expect.join('|')}`, MOVES[from].cancelInto.join(',') === expect.join(','));
    for (const t of expect) check(`isChainable(${from},${t})`, isChainable(from, t));
  }
}
for (const id of ['HP3A', 'HP3B', 'LP3A', 'LP3B', 'HK3A', 'HK3B', 'LK3A', 'LK3B', 'special', 'rush']) {
  check(`${id} ne chain pas`, MOVES[id].cancelInto.length === 0 && !MOVE_IDS.some((t) => isChainable(id, t)));
}

// --- 5. Launchers, rush, immuabilité ---------------------------------------
for (const id of EXPECTED_IDS) {
  check(`${id} launcher ⟺ 3A`, MOVES[id].launcher === id.endsWith('3A'));
}
{
  const r = MOVES.rush;
  check('rush selfDamage > 0', r.selfDamage > 0, String(r.selfDamage));
  check('rush invulnFrames = STATE_TIMING.rushInvuln', r.invulnFrames === STATE_TIMING.rushInvuln);
  check('rush hitstun = STATE_TIMING.rush', r.hitstun === STATE_TIMING.rush);
  check('non-rush selfDamage = 0', ['HP1', 'LP2', 'HK3B', 'LK3A', 'special'].every((id) => MOVES[id].selfDamage === 0));
  check('non-rush invulnFrames = 0', ['HP1', 'LP2', 'HK3B', 'LK3A', 'special'].every((id) => MOVES[id].invulnFrames === 0));
  check('MOVES figé', Object.isFrozen(MOVES) && Object.isFrozen(MOVES.HP1) && Object.isFrozen(MOVES.HP1.hitbox));
  check('makeMove produit un move figé', Object.isFrozen(makeMove('special', 'special')));
}

rmSync(out, { recursive: true, force: true });
console.log(failures === 0 ? 'moveset.unit: PASS' : `moveset.unit: ${failures} échec(s)`);
process.exit(failures === 0 ? 0 : 1);