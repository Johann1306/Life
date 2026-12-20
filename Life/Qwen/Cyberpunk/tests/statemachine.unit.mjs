/**
 * Test unitaire de src/core/StateMachine.ts (T-006).
 * Compile le module TS en strict vers un dossier temporaire, l'importe dans
 * Node, puis valide : durée en frames, cycle enter/exit, guard/force,
 * différé de la bascule, chaînes d'états durés, elapsed, reset, états infinis.
 * Zéro framework : `node tests/statemachine.unit.mjs`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');
const out = mkdtempSync(join(tmpdir(), 'statemachine-unit-'));
const DT = 1 / 60;

let failures = 0;
const check = (name, cond, detail = '') => {
  if (cond) {
    console.log(`  OK   ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
};

// 1) Compilation strict (options du projet) de StateMachine.ts (+ import GameConfig).
const tscBin = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
try {
  execFileSync(process.execPath, [
    tscBin,
    '--strict', '--target', 'ES2022', '--module', 'CommonJS',
    '--moduleResolution', 'Node10', '--outDir', out, join(src, 'core', 'StateMachine.ts'),
  ], { stdio: 'pipe' });
  console.log('  OK   tsc --strict compile StateMachine.ts');
} catch (e) {
  failures++;
  console.error('  FAIL tsc --strict compile StateMachine.ts\n' + String(e.stderr ?? e));
}

writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');
const { StateMachine } = await import(pathToFileURL(join(out, 'core', 'StateMachine.js')).href);

// --- Journal partagé de cycle de vie ----------------------------------------
const log = [];
const track = (name) => ({
  enter: (from) => log.push(`enter:${name}<-${from ?? 'null'}`),
  update: () => log.push(`update:${name}`),
  exit: (to) => log.push(`exit:${name}->${to}`),
});

/** FSM Fighter minimale : IDLE (infini) + chaîne d'attaque 4+3+5 = 12 frames. */
const makeFighter = () => {
  const fsm = new StateMachine('IDLE', 'IDLE');
  for (const s of ['IDLE', 'WALK', 'CROUCH', 'JUMP', 'ATTACK_STARTUP', 'ATTACK_ACTIVE',
    'ATTACK_RECOVERY', 'HITSTUN', 'BLOCKSTUN', 'RUSH', 'KO']) fsm.addState(s, {});
  fsm.addState('ATTACK_STARTUP', { duration: 4, next: 'ATTACK_ACTIVE' });
  fsm.addState('ATTACK_ACTIVE', { duration: 3, next: 'ATTACK_RECOVERY' });
  fsm.addState('ATTACK_RECOVERY', { duration: 5, next: 'IDLE' });
  return fsm;
};

// --- 2. État de 12 frames : auto-transition exactement après 12 ticks ----------
{
  const fsm = makeFighter();
  fsm.setState('ATTACK_STARTUP');
  fsm.update(DT); // la bascule a lieu en fin de step
  check('12 frames : current = STARTUP après 1er step', fsm.current === 'ATTACK_STARTUP');
  let i = 0;
  while (fsm.current === 'ATTACK_STARTUP' && i < 50) { fsm.update(DT); i++; }
  check('STARTUP (4f) quitte après exactement 4 ticks', i === 4, `=${i}`);
  while (fsm.current === 'ATTACK_ACTIVE' && i < 50) { fsm.update(DT); i++; }
  check('ACTIVE (3f) quitte après 3 ticks de plus', i === 7, `=${i}`);
  while (fsm.current === 'ATTACK_RECOVERY' && i < 50) { fsm.update(DT); i++; }
  check('RECOVERY (5f) quitte après 5 ticks de plus', i === 12, `=${i}`);
  check('retour à IDLE après 12 ticks', fsm.current === 'IDLE');
  for (let k = 0; k < 10; k++) fsm.update(DT);
  check('IDLE (sans durée) ne bouge plus', fsm.current === 'IDLE' && fsm.isLast);
}

// --- 3. enter/exit une fois par transition, ordre, from=null au premier ---------
{
  log.length = 0;
  const fsm = new StateMachine('A', 'A');
  fsm.addState('A', track('A'));
  fsm.addState('B', { ...track('B'), duration: 2, next: 'A' });
  // L'enter de l'état initial est déclenché paresseusement au premier step,
  // avec from = null.
  fsm.update(DT);
  check('enter initial avec from=null', log.join() === 'enter:A<-null,update:A', log.join());
  fsm.setState('B');
  fsm.update(DT);
  check('premier enter B avec from=A', log.join() === 'enter:A<-null,update:A,update:A,exit:A->B,enter:B<-A', log.join());
  log.length = 0;
  log.length = 0;
  fsm.update(DT);
  check('B duré 2f : 1er tick, toujours B', fsm.current === 'B' && log.join() === 'update:B', log.join());
  fsm.update(DT);
  check('B duré 2f : sortie auto vers A au 2e tick', fsm.current === 'A' && log.join() === 'update:B,update:B,exit:B->A,enter:A<-B', log.join());
  check('aucun enter dupliqué', log.filter((l) => l.startsWith('enter:A')).length === 1);
}

// --- 4. setState depuis n'importe quel état ; no-op si même état ---------------
{
  const fsm = makeFighter();
  fsm.setState('ATTACK_ACTIVE');
  fsm.update(DT);
  check('setState vers ACTIVE effectif au step suivant', fsm.current === 'ATTACK_ACTIVE');
  fsm.setState('ATTACK_ACTIVE');
  check('setState même état = no-op', fsm.current === 'ATTACK_ACTIVE' && fsm.elapsed === 0);
  fsm.update(DT);
  fsm.setState('KO');
  check('setState KO différé pendant update (pas de double bascule)', fsm.current === 'ATTACK_ACTIVE');
  fsm.update(DT);
  check('KO appliqué au step suivant', fsm.current === 'KO');
  let threw = false;
  try { fsm.setState('NOPE'); } catch { threw = true; }
  check('setState état inconnu → throw', threw);
}

// --- 5. Guard : refusé sans force, autorisé avec force --------------------------
{
  const fsm = makeFighter();
  fsm.setGuard((from, to) => !(from === 'IDLE' && to === 'KO'));
  check('canTransition IDLE→KO refusé', !fsm.canTransition('IDLE', 'KO'));
  check('canTransition IDLE→WALK autorisé', fsm.canTransition('IDLE', 'WALK'));
  fsm.setState('KO');
  fsm.update(DT);
  check('guard bloque KO depuis IDLE', fsm.current === 'IDLE');
  fsm.setState('KO', true);
  fsm.update(DT);
  check('force=true court-circuite le guard', fsm.current === 'KO');
  fsm.setState('IDLE');
  check('setState KO→IDLE (guard inoffensif)', fsm.current === 'KO');
  fsm.update(DT);
  check('guard ne bloque pas KO→IDLE', fsm.current === 'IDLE');
}

// --- 6. update du nouvel état non appelé pendant le step de transition ---------
{
  log.length = 0;
  const fsm = new StateMachine('A', 'A');
  fsm.addState('A', track('A'));
  fsm.addState('B', track('B'));
  fsm.setState('B');
  fsm.update(DT);
  check('step de transition : pas d\'update:B', !log.includes('update:B'), log.join());
  fsm.update(DT);
  check('step suivant : update:B appelé', log.includes('update:B'));
}

// --- 7. Chaîne STARTUP→ACTIVE→RECOVERY→IDLE ---------------------------------
{
  const fsm = makeFighter();
  fsm.setState('ATTACK_STARTUP');
  const seen = [];
  for (let i = 0; i < 12; i++) { fsm.update(DT); seen.push(fsm.current); }
  check('chaîne 12 frames : séquence des états',
    seen.join() === ['ATTACK_STARTUP', 'ATTACK_STARTUP', 'ATTACK_STARTUP', 'ATTACK_STARTUP',
      'ATTACK_ACTIVE', 'ATTACK_ACTIVE', 'ATTACK_ACTIVE', 'ATTACK_RECOVERY', 'ATTACK_RECOVERY',
      'ATTACK_RECOVERY', 'ATTACK_RECOVERY', 'ATTACK_RECOVERY'].join(), seen.join());
  fsm.update(DT);
  check('13e tick : IDLE', fsm.current === 'IDLE');
}

// --- 8. elapsed ≈ frames/60 ; reset() ---------------------------------------
{
  const fsm = makeFighter();
  fsm.setState('ATTACK_STARTUP');
  for (let i = 0; i < 4; i++) fsm.update(DT); // 1er step = bascule (elapsed 0), puis 3 frames
  check('elapsed ≈ 3/60 après 3 ticks', Math.abs(fsm.elapsed - 3 / 60) < 1e-9, `=${fsm.elapsed}`);
  fsm.reset();
  check('reset → IDLE', fsm.current === 'IDLE');
  check('reset → elapsed 0', fsm.elapsed === 0);
  fsm.update(DT);
  check('elapsed après reset + 1 tick = 1/60', Math.abs(fsm.elapsed - DT) < 1e-9);
}

// --- 9. État sans durée : pas d'auto-transition -------------------------------
{
  const fsm = new StateMachine('STAY', 'STAY');
  fsm.addState('STAY', {});
  for (let i = 0; i < 1000; i++) fsm.update(DT);
  check('1000 ticks sans durée : toujours STAY', fsm.current === 'STAY' && fsm.isLast);
  check('elapsed croît sans limite', Math.abs(fsm.elapsed - 1000 / 60) < 1e-6);
}

// --- 10. next absent sur état duré → defaultState -----------------------------
{
  const fsm = new StateMachine('A', 'B');
  fsm.addState('A', { duration: 1 });
  fsm.addState('B', {});
  fsm.setState('A');
  fsm.update(DT);
  check('état duré sans next → defaultState', fsm.current === 'B');
}

rmSync(out, { recursive: true, force: true });

console.log(failures === 0 ? '\nSTATEMACHINE UNIT: PASS' : `\nSTATEMACHINE UNIT: FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
