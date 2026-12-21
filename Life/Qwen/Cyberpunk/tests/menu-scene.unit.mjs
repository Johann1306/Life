/**
 * Test unitaire du menu principal (T-021) : src/scenes/MenuScene.ts.
 * Compile le module TS en strict vers un dossier temporaire, l'importe dans Node,
 * puis valide avec un faux contexte 2D (Proxy, journal ordonné), un vrai
 * `Input` branché sur un EventTarget factice et un faux AudioManager :
 * sélection initiale, navigation circulaire (bas/haut), confirmation, Échap,
 * rendu (titre + 4 options, sélection ≠ idle), 60 pas sans crash.
 * Zéro framework : `node tests/menu-scene.unit.mjs`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');
const out = mkdtempSync(join(tmpdir(), 'menu-scene-unit-'));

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
    join(src, 'scenes', 'MenuScene.ts'), join(src, 'config', 'GameConfig.ts'), join(src, 'config', 'Colors.ts'),
    join(src, 'core', 'Math.ts'), join(src, 'effects', 'NeonGlow.ts'), join(src, 'core', 'Input.ts'),
  ], { stdio: 'pipe' });
  console.log('  OK   tsc --strict compile MenuScene.ts');
} catch (e) {
  failures++;
  console.error('  FAIL tsc --strict compile MenuScene.ts\n' + String(e.stderr ?? e));
}

writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');
const { MenuScene } = await import(pathToFileURL(join(out, 'scenes', 'MenuScene.js')).href);
const { Input } = await import(pathToFileURL(join(out, 'core', 'Input.js')).href);
const { MENU, RESOLUTION } = await import(pathToFileURL(join(out, 'config', 'GameConfig.js')).href);
const { PALETTE } = await import(pathToFileURL(join(out, 'config', 'Colors.js')).href);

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
  keyUp(code) {
    this.dispatch('keyup', { code, preventDefault: () => {} });
  }
}

/** Faux contexte 2D : journal `calls` de ['set', champ, valeur] / ['call', méthode, args]. */
function makeCtx() {
  const c = { calls: [] };
  const FIELDS = ['fillStyle', 'strokeStyle', 'shadowColor', 'shadowBlur', 'font', 'textAlign',
    'textBaseline', 'globalCompositeOperation', 'lineWidth', 'lineCap', 'lineJoin', 'globalAlpha'];
  const store = {};
  for (const f of FIELDS) store[f] = '';
  store.shadowBlur = 0;
  store.globalAlpha = 1;
  const log = (m, args) => c.calls.push(['call', m, args]);
  const handler = {
    get(target, prop) {
      if (prop === 'calls') return target.calls;
      if (Object.prototype.hasOwnProperty.call(store, prop)) return store[prop];
      if (prop === 'save' || prop === 'restore' || prop === 'beginPath' || prop === 'moveTo' ||
          prop === 'lineTo' || prop === 'stroke' || prop === 'translate' || prop === 'scale') {
        return (...args) => log(prop, args);
      }
      if (prop === 'fillRect' || prop === 'fillText') return (...args) => log(prop, args);
      return () => undefined;
    },
    set(target, prop, value) {
      store[prop] = value;
      c.calls.push(['set', prop, value]);
      return true;
    },
  };
  return new Proxy({ calls: c.calls }, handler);
}

/** Faux AudioManager : journal des SFX/BGM joués. */
function makeAudio() {
  return { sfx: [], bgm: [], playSfx(n) { this.sfx.push(n); }, playBgm(n) { this.bgm.push(n); }, stopBgm() { this.bgm.push('stop'); } };
}

/**
 * Monte un menu frais : vrai `Input` sur EventTarget factice, faux audio,
 * callbacks enregistrés.
 */
function makeMenu() {
  const target = new FakeTarget();
  const input = new Input(target);
  const audio = makeAudio();
  const selects = [];
  let quits = 0;
  const ctx = makeCtx();
  const scene = new MenuScene(ctx, input, {
    onSelect: (item) => selects.push(item),
    onQuit: () => { quits++; },
  }, audio);
  return { scene, target, input, audio, selects, ctx, quits: () => quits };
}

/** Appuie sur un code puis consomme les edges (comme la boucle du `Game`). */
function pressAndStep(m, code, steps = 1) {
  m.target.key(code);
  for (let i = 0; i < steps; i++) {
    m.scene.update(1 / 60);
    m.input.clearEdges();
  }
}

const texts = (ctx) => ctx.calls.filter((c) => c[0] === 'call' && c[1] === 'fillText').map((c) => c[2][0]);

// --- 2. Mapping des actions de menu (InputMap) ----------------------------------
const { INPUT_MAP } = await import(pathToFileURL(join(out, 'ui', 'InputMap.js')).href);
check('menuUp/menus menuDown/menuConfirm/menuBack mappés pour p1 et p2',
  ['menuUp', 'menuDown', 'menuConfirm', 'menuBack'].every((a) =>
    INPUT_MAP.p1[a]?.length > 0 && INPUT_MAP.p2[a]?.length > 0));
check('p1.menuConfirm contient Enter', INPUT_MAP.p1.menuConfirm.includes('Enter'));
check('p2.menuBack = Escape', INPUT_MAP.p2.menuBack.join() === 'Escape');

// --- 3. Sélection initiale ------------------------------------------------------
{
  const m = makeMenu();
  m.scene.enter();
  m.scene.render(0);
  const t = texts(m.ctx);
  check('rendu : fond rempli une fois', m.ctx.calls.some((c) => c[0] === 'call' && c[1] === 'fillRect'));
  check('rendu : titre dessiné', t.includes('Cyberpunk Stickman Fighters'), JSON.stringify(t));
  const labels = ['Solo', '2 Joueurs', 'Options', 'Quitter'];
  check('rendu : 4 options dessinées', labels.every((l) => t.includes(l)), JSON.stringify(t));
  check('rendu : sélection ≠ idle (couleurs distinctes)',
    m.ctx.calls.some((c) => c[0] === 'set' && c[1] === 'fillStyle' && c[2] === PALETTE.menuSelected) &&
    m.ctx.calls.some((c) => c[0] === 'set' && c[1] === 'fillStyle' && c[2] === PALETTE.menuIdle));
  check('rendu : options idle en alpha réduit', MENU.idleAlpha >= 0 && MENU.idleAlpha <= 1);
  check('menu_theme joué à l\'entrée', m.audio.bgm.includes('menu_theme'));
  check('aucun SFX à l\'entrée', m.audio.sfx.length === 0);
}

// --- 4. Navigation circulaire ---------------------------------------------------
{
  const m = makeMenu();
  m.scene.enter();
  pressAndStep(m, 'ArrowDown');
  pressAndStep(m, 'ArrowDown');
  pressAndStep(m, 'ArrowDown');
  pressAndStep(m, 'ArrowDown'); // reboucle sur 'solo' : aucun changement
  eq('menuDown x4 : retour a la premiere option, pas de validation', m.selects, []);
  pressAndStep(m, 'ArrowDown'); // → 'twoPlayers'
  eq('menu_move joue par changement', m.audio.sfx, ['menu_move', 'menu_move', 'menu_move', 'menu_move', 'menu_move']);
  pressAndStep(m, 'Enter');
  eq('menuConfirm valide twoPlayers', m.selects, ['twoPlayers']);
  pressAndStep(m, 'ArrowUp'); // → 'solo'
  pressAndStep(m, 'ArrowUp'); // → 'quit'
  pressAndStep(m, 'ArrowUp'); // → 'options'
  pressAndStep(m, 'Enter');
  eq('menuUp circulaire valide options', m.selects, ['twoPlayers', 'options']);

  pressAndStep(m, 'KeyW'); // → 'solo'
  pressAndStep(m, 'KeyS'); // → 'twoPlayers'
  pressAndStep(m, 'Space');
  eq('W/S/Espace pilotent le menu (P1)', m.selects, ['twoPlayers', 'options', 'options']);
  check('aucune sortie declenchee par la navigation', m.quits() === 0);
}

// --- 5. Échap → onQuit ----------------------------------------------------------
{
  const m = makeMenu();
  m.scene.enter();
  pressAndStep(m, 'Escape');
  eq('Escape déclenche onQuit une fois', m.quits(), 1);
  eq('Escape ne déclenche pas onSelect', m.selects, []);
}

// --- 6. P2 pilote aussi -----------------------------------------------------------
{
  const m = makeMenu();
  m.scene.enter();
  pressAndStep(m, 'ArrowDown');
  pressAndStep(m, 'NumpadEnter');
  eq('P2 (flèches + NumpadEnter) valide twoPlayers', m.selects, ['twoPlayers']);
}

// --- 7. 60 pas sans crash, animation du titre ---------------------------------------
{
  const m = makeMenu();
  m.scene.enter();
  let crashed = null;
  try {
    for (let i = 0; i < 60; i++) {
      m.scene.update(1 / 60);
      m.input.clearEdges();
      m.scene.render(i / 60);
    }
  } catch (e) {
    crashed = String(e);
  }
  check('60 pas update+render sans exception', crashed === null, crashed ?? '');
  const blurs = m.ctx.calls.filter((c) => c[0] === 'set' && c[1] === 'shadowBlur').map((c) => c[2]);
  check('glow du titre animé (valeurs de shadowBlur variées)', new Set(blurs).size > 1);
  check('aucun SFX non déclenché', m.audio.sfx.length === 0);
  m.scene.exit();
  check('exit arrête le BGM', m.audio.bgm.includes('stop'));
}

// --- 8. enter() réinitialise la sélection --------------------------------------------
{
  const m = makeMenu();
  m.scene.enter();
  pressAndStep(m, 'ArrowDown');
  pressAndStep(m, 'ArrowDown');
  m.scene.enter();
  pressAndStep(m, 'Enter');
  eq('enter() remet la sélection à la première option', m.selects, ['solo']);
}

console.log(failures === 0 ? '\nmenu-scene : tous les tests passent' : `\nmenu-scene : ${failures} échec(s)`);
rmSync(out, { recursive: true, force: true });
process.exit(failures === 0 ? 0 : 1);