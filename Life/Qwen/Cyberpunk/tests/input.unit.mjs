/**
 * Test unitaire de src/core/Input.ts + src/ui/InputMap.ts (T-005).
 * Compile les modules TS en strict vers un dossier temporaire, importe-les dans
 * Node avec un EventTarget factice, puis simule keydown/keyup/repeat/blur.
 * Zéro framework : `node tests/input.unit.mjs`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');
const out = mkdtempSync(join(tmpdir(), 'input-unit-'));

let failures = 0;
const check = (name, cond, detail = '') => {
  if (cond) {
    console.log(`  OK   ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
};

// 1) Compile Input.ts + InputMap.ts (et leurs imports de type) en strict.
const tscBin = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
try {
  execFileSync(process.execPath, [
    tscBin,
    '--strict', '--target', 'ES2022', '--module', 'CommonJS',
    '--moduleResolution', 'Node10', '--outDir', out, join(src, 'core', 'Input.ts'),
  ], { stdio: 'pipe' });
  console.log('  OK   tsc --strict compile Input.ts + InputMap.ts');
} catch (e) {
  failures++;
  console.error('  FAIL tsc --strict compile Input.ts\n' + String(e.stderr ?? e));
}

// Le dossier temporaire est hors du projet (pas de "type": "module") : les
// fichiers .js compilés en CommonJS sont importés tel quel (require sans
// extension résolu par Node).
writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');

// 2) Importe les modules compilés.
const InputMod = await import(pathToFileURL(join(out, 'core', 'Input.js')).href);
const MapMod = await import(pathToFileURL(join(out, 'ui', 'InputMap.js')).href);
const { Input } = InputMod;
const { INPUT_MAP, PREVENT_DEFAULT_CODES } = MapMod;

// --- Harnais : EventTarget minimal capturant les handlers -------------------
class FakeTarget {
  constructor() {
    this.handlers = new Map();
    this.defaultPrevented = 0;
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
  key(code, { repeat = false } = {}) {
    this.dispatch('keydown', { code, repeat, preventDefault: () => { this.defaultPrevented++; } });
  }
  keyUp(code) {
    this.dispatch('keyup', { code, preventDefault: () => { this.defaultPrevented++; } });
  }
  blur() {
    this.dispatch('blur', {});
  }
  listenerCount() {
    let n = 0;
    for (const set of this.handlers.values()) n += set.size;
    return n;
  }
}

// --- Données du mapping ----------------------------------------------------
check('INPUT_MAP couvre p1 et p2', INPUT_MAP.p1 && INPUT_MAP.p2);
const ACTIONS = ['moveLeft', 'moveRight', 'jump', 'crouch', 'punchHigh', 'punchLow',
  'kickHigh', 'kickLow', 'blockHigh', 'blockLow', 'special', 'rush'];
check('toutes les actions mappées pour p1 et p2',
  ACTIONS.every((a) => INPUT_MAP.p1[a]?.length > 0 && INPUT_MAP.p2[a]?.length > 0));
check('P1 punchHigh = KeyF', INPUT_MAP.p1.punchHigh.join() === 'KeyF');
check('P2 punchHigh = Numpad1', INPUT_MAP.p2.punchHigh.join() === 'Numpad1');
check('P2 rush = NumpadEnter (≠ Enter)', INPUT_MAP.p2.rush.join() === 'NumpadEnter');
check('P1 rush = ShiftLeft+ShiftRight', INPUT_MAP.p1.rush.join() === 'ShiftLeft,ShiftRight');
// Les actions de menu (T-021) sont volontairement identiques pour P1 et P2
// (un seul menu partagé) ; la séparation stricte ne s'applique qu'aux actions de combat.
const fightActions = (map) => Object.entries(map)
  .filter(([a]) => !a.startsWith('menu')).flatMap(([, codes]) => codes);
check('aucun code de combat partagé entre P1 et P2',
  fightActions(INPUT_MAP.p1).every((c) => !fightActions(INPUT_MAP.p2).includes(c)));
check('actions de menu identiques pour P1 et P2',
  ['menuUp', 'menuDown', 'menuConfirm', 'menuBack'].every((a) =>
    INPUT_MAP.p1[a]?.join() === INPUT_MAP.p2[a]?.join()));
check('PREVENT_DEFAULT_CODES contient Space, flèches, Shift, Numpad0..6, NumpadEnter',
  ['Space', 'ArrowLeft', 'ArrowUp', 'ShiftLeft', 'Numpad0', 'Numpad6', 'NumpadEnter']
    .every((c) => PREVENT_DEFAULT_CODES.has(c)));
check('PREVENT_DEFAULT_CODES ne contient pas Enter', !PREVENT_DEFAULT_CODES.has('Enter'));
check('PREVENT_DEFAULT_CODES ne contient pas KeyF', !PREVENT_DEFAULT_CODES.has('KeyF'));

// --- 3. isHeld après keydown ; indépendance P1/P2 -----------------------------
{
  const t = new FakeTarget();
  const input = new Input(t);
  t.key('KeyF');
  check('isHeld p1.punchHigh après KeyF', input.isHeld('p1', 'punchHigh'));
  check('isHeld p2.punchHigh non affecté par KeyF', !input.isHeld('p2', 'punchHigh'));
  t.key('Numpad1');
  check('P1 et P2 simultanés : les deux isHeld', input.isHeld('p1', 'punchHigh') && input.isHeld('p2', 'punchHigh'));
  t.keyUp('KeyF');
  check('keyup P1 ne touche pas P2', !input.isHeld('p1', 'punchHigh') && input.isHeld('p2', 'punchHigh'));
  check('justReleased p1.punchHigh', input.justReleased('p1', 'punchHigh'));
  check('pas de justReleased p2', !input.justReleased('p2', 'punchHigh'));
  input.destroy();
}

// --- 4. Edge dure exactement 1 clearEdges ----------------------------------
{
  const t = new FakeTarget();
  const input = new Input(t);
  t.key('KeyW');
  check('justPressed p1.jump', input.justPressed('p1', 'jump'));
  input.clearEdges();
  check('justPressed consommé après clearEdges', !input.justPressed('p1', 'jump'));
  check('isHeld toujours vrai après clearEdges', input.isHeld('p1', 'jump'));
  // Maintien : aucun edge supplémentaire.
  input.clearEdges();
  check('pas de justPressed fantôme au step suivant', !input.justPressed('p1', 'jump'));
  t.keyUp('KeyW');
  check('justReleased après keyup', input.justReleased('p1', 'jump'));
  input.clearEdges();
  check('justReleased consommé', !input.justReleased('p1', 'jump'));
  check('plus aucun edge après relâchement', !input.justPressed('p1', 'jump'));
  input.destroy();
}

// --- 5. Key repeat ignoré ----------------------------------------------------
{
  const t = new FakeTarget();
  const input = new Input(t);
  t.key('KeyD');
  input.clearEdges();
  t.key('KeyD', { repeat: true });
  t.key('KeyD', { repeat: true });
  check('repeat ignoré : pas de justPressed', !input.justPressed('p1', 'moveRight'));
  check('repeat ignoré : isHeld inchangé', input.isHeld('p1', 'moveRight'));
  input.destroy();
}

// --- 6. Blur vide held et edges ----------------------------------------------
{
  const t = new FakeTarget();
  const input = new Input(t);
  t.key('KeyA');
  t.key('ArrowLeft');
  t.blur();
  check('blur : held vidé', !input.isHeld('p1', 'moveLeft') && !input.isHeld('p2', 'moveLeft'));
  check('blur : edges vidé', !input.justPressed('p1', 'moveLeft') && !input.justPressed('p2', 'moveLeft'));
  input.destroy();
}

// --- 7. preventDefault sur les codes réservés, pas ailleurs ---------------------
{
  const t = new FakeTarget();
  const input = new Input(t);
  t.key('Space');
  t.key('ArrowDown');
  t.key('NumpadEnter');
  t.key('KeyF');
  check('preventDefault appelé pour Space/ArrowDown/NumpadEnter seulement', t.defaultPrevented === 3,
    `=${t.defaultPrevented}`);
  input.destroy();
}

// --- 8. destroy retire les écouteurs ------------------------------------------
{
  const t = new FakeTarget();
  const input = new Input(t);
  check('3 écouteurs enregistrés', t.listenerCount() === 3);
  input.destroy();
  check('destroy retire tous les écouteurs', t.listenerCount() === 0);
  t.key('KeyF');
  check('après destroy, plus d\'état', !input.isHeld('p1', 'punchHigh'));
}

// --- 9. Actions multiples (ShiftLeft/ShiftRight) --------------------------------
{
  const t = new FakeTarget();
  const input = new Input(t);
  t.key('ShiftRight');
  check('ShiftRight déclenche p1.rush', input.isHeld('p1', 'rush'));
  t.keyUp('ShiftRight');
  t.key('ShiftLeft');
  check('ShiftLeft déclenche p1.rush', input.isHeld('p1', 'rush'));
  input.destroy();
}

rmSync(out, { recursive: true, force: true });

console.log(failures === 0 ? '\nINPUT UNIT: PASS' : `\nINPUT UNIT: FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
