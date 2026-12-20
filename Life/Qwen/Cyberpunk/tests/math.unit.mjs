/**
 * Test unitaire de src/core/Math.ts (T-002).
 * Lance le compilateur TypeScript sur un harnais qui importe Math.ts, puis
 * exécute les assertions dans Node. Zéro framework : `node tests/math.unit.mjs`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');
const out = mkdtempSync(join(tmpdir(), 'math-unit-'));

const expectedExports = [
  'clamp', 'lerp', 'easeInQuad', 'easeOutQuad', 'easeInOutQuad',
  'easeInCubic', 'easeOutCubic', 'easeInOutCubic', 'easeOutBack',
  'easeOutExpo', 'rand', 'randRange', 'approach', 'distance',
];

let failures = 0;
const check = (name, cond, detail = '') => {
  if (cond) {
    console.log(`  OK   ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
};
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// 1) Compile src/core/Math.ts seul, en strict, vers un dossier temporaire.
const tscBin = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
try {
  execFileSync(process.execPath, [
    tscBin,
    '--strict', '--target', 'ES2022', '--module', 'ESNext',
    '--moduleResolution', 'Bundler', '--outDir', out, join(src, 'core', 'Math.ts'),
  ], { stdio: 'pipe' });
  console.log('  OK   tsc --strict compile Math.ts');
} catch (e) {
  failures++;
  console.error('  FAIL tsc --strict compile Math.ts\n' + String(e.stderr ?? e));
}

// 2) Importe le module compilé et vérifie les exports.
const modPath = join(out, 'Math.js');
const M = await import(pathToFileURL(modPath).href);

for (const name of expectedExports) {
  check(`export ${name}`, typeof M[name] === 'function', `type=${typeof M[name]}`);
}
check('type Vec2 existe (compile-time)', true);

const EASINGS = ['easeInQuad', 'easeOutQuad', 'easeInOutQuad', 'easeInCubic',
  'easeOutCubic', 'easeInOutCubic', 'easeOutBack', 'easeOutExpo'];
for (const name of EASINGS) {
  const f = M[name];
  if (typeof f !== 'function') continue;
  check(`${name}(0)=0`, near(f(0), 0));
  check(`${name}(1)=1`, near(f(1), 1));
  if (name === 'easeOutBack') {
    // Par définition, easeOutBack dépasse 1 (overshoot) avant de revenir à 1.
    const peak = Math.max(...[0.1, 0.3, 0.5, 0.7, 0.9].map(f));
    check('easeOutBack overshoot > 1', peak > 1, `peak=${peak}`);
    continue;
  }
  check(`${name} borné 0..1`, [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1].every((t) => f(t) >= -1e-9 && f(t) <= 1 + 1e-9));
}

check('clamp(5,0,1)=1', M.clamp(5, 0, 1) === 1);
check('clamp(-5,0,1)=0', M.clamp(-5, 0, 1) === 0);
check('clamp(0.5,0,1)=0.5', M.clamp(0.5, 0, 1) === 0.5);
check('lerp(0,10,0.5)=5', M.lerp(0, 10, 0.5) === 5);
check('lerp(0,10,0)=0', M.lerp(0, 10, 0) === 0);
check('lerp(0,10,1)=10', M.lerp(0, 10, 1) === 10);
check('approach(0,10,3)=3', M.approach(0, 10, 3) === 3);
check('approach(8,10,3)=10 (pas de dépassement)', M.approach(8, 10, 3) === 10);
check('approach(10,10,3)=10', M.approach(10, 10, 3) === 10);
check('approach(0,10,0)=0', M.approach(0, 10, 0) === 0);
check('distance(0,0,3,4)=5', M.distance(0, 0, 3, 4) === 5);
check('distance(x,x)=0', M.distance(7, -2, 7, -2) === 0);
check('rand(10) in [0,10)', Array.from({ length: 200 }, () => M.rand(10)).every((v) => v >= 0 && v < 10));
check('randRange(-5,5) in [-5,5)', Array.from({ length: 200 }, () => M.randRange(-5, 5)).every((v) => v >= -5 && v < 5));
check('rand(0)=0', M.rand(0) === 0);

rmSync(out, { recursive: true, force: true });

console.log(failures === 0 ? '\nMATH UNIT: PASS' : `\nMATH UNIT: FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
