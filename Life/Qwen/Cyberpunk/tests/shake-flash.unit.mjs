/**
 * Test unitaire des effets d'écran T-017 (ScreenShake, Flash, isHeavyHit).
 * Compile les modules TS en strict vers un dossier temporaire, les importe dans
 * Node, puis valide : décroissance exponentielle du shake (0 après < 30 frames),
 * offsets bornés par [-amp, amp], trigger = max (pas la somme), alpha décroissant
 * du flash (0 après frames + marge), reset des deux classes et seuil de lourdeur.
 * Zéro framework : `node tests/shake-flash.unit.mjs`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');
const out = mkdtempSync(join(tmpdir(), 'shake-flash-unit-'));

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
    '--exactOptionalPropertyTypes', '--outDir', out,
    join(src, 'effects', 'ScreenShake.ts'),
    join(src, 'effects', 'Flash.ts'),
    join(src, 'effects', 'HeavyHit.ts'),
  ], { stdio: 'pipe' });
  console.log('  OK   tsc --strict compile ScreenShake/Flash/HeavyHit');
} catch (e) {
  failures++;
  console.error('  FAIL tsc --strict compile ScreenShake/Flash/HeavyHit\n' + String(e.stderr ?? e));
}

writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');
const { ScreenShake } = await import(pathToFileURL(join(out, 'effects', 'ScreenShake.js')).href);
const { Flash } = await import(pathToFileURL(join(out, 'effects', 'Flash.js')).href);
const { isHeavyHit } = await import(pathToFileURL(join(out, 'effects', 'HeavyHit.js')).href);
const { SCREEN_FX, RESOLUTION } = await import(pathToFileURL(join(out, 'config', 'GameConfig.js')).href);
const { PALETTE } = await import(pathToFileURL(join(out, 'config', 'Colors.js')).href);

// --- ScreenShake ----------------------------------------------------------
{
  const shake = new ScreenShake();
  eq('shake : amplitude initiale 0', shake.amplitude, 0);
  eq('shake : offset 0 sans trigger', [shake.getOffsetX(), shake.getOffsetY()], [0, 0]);

  shake.trigger(8);
  eq('shake : trigger(8) fixe l\'amplitude', shake.amplitude, 8);

  // Décroissance stricte frame par frame, puis extinction rapide.
  let prev = shake.amplitude;
  let strictlyDecreasing = true;
  let framesToZero = -1;
  for (let i = 1; i <= 40; i++) {
    shake.update();
    const a = shake.amplitude;
    if (a > 0 && a >= prev) strictlyDecreasing = false;
    prev = a;
    if (a === 0 && framesToZero < 0) framesToZero = i;
  }
  check('shake : amplitude strictement décroissante', strictlyDecreasing);
  check('shake : amplitude nulle après < 30 frames', framesToZero >= 0 && framesToZero < 30, `frames=${framesToZero}`);
  eq('shake : offsets nuls une fois éteint', [shake.getOffsetX(), shake.getOffsetY()], [0, 0]);

  // Offsets bornés par [-amp, amp].
  shake.trigger(6);
  let inBounds = true;
  for (let i = 0; i < 200; i++) {
    const x = shake.getOffsetX();
    const y = shake.getOffsetY();
    if (Math.abs(x) > 6 || Math.abs(y) > 6) inBounds = false;
  }
  check('shake : offsets dans [-amp, amp]', inBounds);

  // Deux triggers : max, pas la somme.
  shake.reset();
  eq('shake : reset éteint', shake.amplitude, 0);
  shake.trigger(4);
  shake.trigger(8);
  eq('shake : trigger successif = max (pas la somme)', shake.amplitude, 8);
  shake.trigger(5);
  eq('shake : trigger plus faible ignoré', shake.amplitude, 8);
  shake.reset();
  eq('shake : reset final', shake.amplitude, 0);
}

// --- Flash ----------------------------------------------------------------
{
  const flash = new Flash();
  eq('flash : alpha initial 0', flash.alpha, 0);

  flash.trigger(PALETTE.white, SCREEN_FX.flashHeavyFrames);
  eq('flash : trigger fixe alpha 1', flash.alpha, 1);

  let prev = flash.alpha;
  let strictlyDecreasing = true;
  let framesToZero = -1;
  for (let i = 1; i <= 40; i++) {
    flash.update();
    const a = flash.alpha;
    if (a > 0 && a >= prev) strictlyDecreasing = false;
    prev = a;
    if (a === 0 && framesToZero < 0) framesToZero = i;
  }
  check('flash : alpha strictement décroissant', strictlyDecreasing);
  check('flash : alpha nul après frames + marge', framesToZero >= SCREEN_FX.flashHeavyFrames && framesToZero < SCREEN_FX.flashHeavyFrames + 20, `frames=${framesToZero}`);

  // render avec un faux ctx : dessine seulement si alpha > 0.
  const calls = [];
  const ctx = {
    save: () => calls.push('save'),
    restore: () => calls.push('restore'),
    fillRect: (...args) => calls.push(['fillRect', ...args]),
    globalAlpha: 1,
    fillStyle: '',
  };
  flash.render(ctx);
  eq('flash : rien rendu quand alpha = 0', calls, []);
  flash.trigger(PALETTE.damageRed, SCREEN_FX.flashDamageFrames);
  flash.render(ctx);
  eq('flash : rendu plein écran quand alpha > 0', calls, ['save', ['fillRect', 0, 0, RESOLUTION.width, RESOLUTION.height], 'restore']);
  eq('flash : couleur transmise', ctx.fillStyle, PALETTE.damageRed);
  eq('flash : globalAlpha <= flashMaxAlpha', ctx.globalAlpha <= SCREEN_FX.flashMaxAlpha, true);

  flash.reset();
  eq('flash : reset remet alpha à 0', flash.alpha, 0);
  eq('flash : reset remet la vie à 0', flash.lifeFrames, 0);
}

// --- isHeavyHit ----------------------------------------------------------------
{
  eq('isHeavyHit : dégât léger non bloqué → false', isHeavyHit(6, false), false);
  eq('isHeavyHit : dégât léger bloqué → false', isHeavyHit(6, true), false);
  eq('isHeavyHit : dégât lourd non bloqué → true', isHeavyHit(12, false), true);
  eq('isHeavyHit : dégât lourd bloqué → false', isHeavyHit(12, true), false);
}

// --- Bilan ------------------------------------------------------------------------
if (failures > 0) {
  console.error(`\n${failures} échec(s).`);
  process.exit(1);
}
console.log('\nTous les tests shake-flash sont passés.');
rmSync(out, { recursive: true, force: true });
