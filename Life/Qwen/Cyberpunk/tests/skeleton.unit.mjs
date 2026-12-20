/**
 * Test unitaire de src/animation/Skeleton.ts (T-007).
 * Compile le module TS en strict vers un dossier temporaire, l'importe dans
 * Node, puis valide : 16 articulations, symétrie L/R, proportions, copie fraîche
 * de la pose par défaut et rendu (mock ctx : arc, segments, coordonnées, glow).
 * Zéro framework : `node tests/skeleton.unit.mjs`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');
const out = mkdtempSync(join(tmpdir(), 'skeleton-unit-'));

let failures = 0;
const check = (name, cond, detail = '') => {
  if (cond) {
    console.log(`  OK   ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
};

// 1) Compilation strict (options du projet) de Skeleton.ts (+ imports).
const tscBin = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
try {
  execFileSync(process.execPath, [
    tscBin,
    '--strict', '--target', 'ES2022', '--module', 'CommonJS',
    '--moduleResolution', 'Node10', '--outDir', out, join(src, 'animation', 'Skeleton.ts'),
  ], { stdio: 'pipe' });
  console.log('  OK   tsc --strict compile Skeleton.ts');
} catch (e) {
  failures++;
  console.error('  FAIL tsc --strict compile Skeleton.ts\n' + String(e.stderr ?? e));
}

writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');
const { defaultSkeleton, drawSkeleton } = await import(
  pathToFileURL(join(out, 'animation', 'Skeleton.js')).href
);
const { SKELETON } = await import(pathToFileURL(join(out, 'config', 'GameConfig.js')).href);

const JOINT_IDS = ['head', 'neck', 'spine', 'hip', 'shoulderL', 'shoulderR', 'elbowL',
  'elbowR', 'handL', 'handR', 'hipL', 'hipR', 'kneeL', 'kneeR', 'footL', 'footR'];
const MIRROR_PAIRS = [
  ['shoulderL', 'shoulderR'], ['elbowL', 'elbowR'], ['handL', 'handR'],
  ['hipL', 'hipR'], ['kneeL', 'kneeR'], ['footL', 'footR'],
];
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// --- 2. Pose par défaut : exactement 16 clés --------------------------------
{
  const s = defaultSkeleton();
  const keys = Object.keys(s).sort();
  check('defaultSkeleton : 16 clés', keys.length === 16, keys.join());
  check('defaultSkeleton : clés = jointIds',
    JOINT_IDS.every((id) => keys.includes(id)) && keys.every((k) => JOINT_IDS.includes(k)));
  check('jointIds : 16 ids dans le bon ordre', SKELETON.jointIds.join() === JOINT_IDS.join());
  check('chaque articulation est {x, y}',
    JOINT_IDS.every((id) => typeof s[id]?.x === 'number' && typeof s[id]?.y === 'number'));
}

// --- 3. Symétrie L/R -------------------------------------------------------
{
  const s = defaultSkeleton();
  check('symétrie L/R (x opposés, y égaux)',
    MIRROR_PAIRS.every(([l, r]) => near(s[l].x, -s[r].x) && near(s[l].y, s[r].y)),
    MIRROR_PAIRS.map(([l, r]) => `${l}=${s[l].x},${s[l].y} ${r}=${s[r].x},${s[r].y}`).join(' '));
  check('axe central (head/neck/spine/hip x=0)',
    ['head', 'neck', 'spine', 'hip'].every((id) => near(s[id].x, 0)));
}

// --- 4. Proportions ---------------------------------------------------------
{
  const s = defaultSkeleton();
  const feetY = Math.max(s.footL.y, s.footR.y);
  const headTop = s.head.y - SKELETON.headRadius;
  check('hauteur totale ≈ 1.8', near(feetY - headTop, SKELETON.totalHeight, 0.02),
    `=${feetY - headTop}`);
  check('largeur d\'épaules ≈ 0.5', near(s.shoulderR.x - s.shoulderL.x, SKELETON.shoulderWidth, 1e-9));
  check('largeur de bassin ≈ 0.28', near(s.hipR.x - s.hipL.x, SKELETON.hipWidth, 1e-9));
}

// --- 5. Copie fraîche à chaque appel ------------------------------------------
{
  const a = defaultSkeleton();
  const b = defaultSkeleton();
  check('objet frais à chaque appel (identité)', a !== b);
  check('pas identité avec SKELETON.defaultPose', a !== SKELETON.defaultPose);
  check('chaque articulation est un nouvel objet', a.head !== b.head && a.head !== SKELETON.defaultPose.head);
  a.head.x = 99;
  a.footL.y = -42;
  const c = defaultSkeleton();
  check('muter une copie n\'affecte pas les appels suivants',
    c.head.x === 0 && c.footL.y === SKELETON.defaultPose.footL.y, `head.x=${c.head.x}`);
}

// --- 6. drawSkeleton avec mock ctx --------------------------------------------
{
  const SCALE = 120;
  const ORIGIN = { x: 200, y: 500 };
  const calls = [];
  const rec = (name) => (...args) => calls.push({ name, args });
  const ctx = {
    save: rec('save'), restore: rec('restore'), beginPath: rec('beginPath'),
    moveTo: rec('moveTo'), lineTo: rec('lineTo'), arc: rec('arc'), stroke: rec('stroke'),
    set globalCompositeOperation(v) { calls.push({ name: 'gco', args: [v] }); },
    get globalCompositeOperation() { return undefined; },
    set strokeStyle(v) { calls.push({ name: 'strokeStyle', args: [v] }); },
    set lineWidth(v) { calls.push({ name: 'lineWidth', args: [v] }); },
    set shadowColor(v) { calls.push({ name: 'shadowColor', args: [v] }); },
    set shadowBlur(v) { calls.push({ name: 'shadowBlur', args: [v] }); },
    set lineCap(v) { calls.push({ name: 'lineCap', args: [v] }); },
    set lineJoin(v) { calls.push({ name: 'lineJoin', args: [v] }); },
  };
  const style = {
    core: '#ff2040', glow: '#ff00ff', lineWidth: 4, scale: SCALE,
    origin: ORIGIN, glowBlur: 7,
  };
  drawSkeleton(ctx, defaultSkeleton(), style);

  const arcs = calls.filter((c) => c.name === 'arc');
  check('arc appelé une fois (tête)', arcs.length === 1, `=${arcs.length}`);
  check('arc centré sur joints.head * scale',
    arcs.length === 1 && arcs[0].args[0] === ORIGIN.x + 0 * SCALE
      && arcs[0].args[1] === ORIGIN.y + SKELETON.defaultPose.head.y * SCALE
      && arcs[0].args[2] === SKELETON.headRadius * SCALE, JSON.stringify(arcs[0]?.args));
  check('stroke appelé deux fois (glow + core)', calls.filter((c) => c.name === 'stroke').length === 2);
  // Le chemin est tracé une seule fois puis stroked deux fois : 14 moveTo/lineTo.
  check('14 os : moveTo/lineTo tracés une fois',
    calls.filter((c) => c.name === 'moveTo').length === 14 && calls.filter((c) => c.name === 'lineTo').length === 14,
    `moveTo=${calls.filter((c) => c.name === 'moveTo').length} lineTo=${calls.filter((c) => c.name === 'lineTo').length}`);
  check('save/restore équilibrés',
    calls.filter((c) => c.name === 'save').length === 1 && calls.filter((c) => c.name === 'restore').length === 1);
  check('lineCap/lineJoin = round',
    calls.some((c) => c.name === 'lineCap' && c.args[0] === 'round')
      && calls.some((c) => c.name === 'lineJoin' && c.args[0] === 'round'));
  check('glowBlur personnalisé appliqué puis remis à 0',
    calls.some((c) => c.name === 'shadowBlur' && c.args[0] === 7)
      && calls.some((c) => c.name === 'shadowBlur' && c.args[0] === 0));
  check('composite : lighter puis source-over',
    calls.filter((c) => c.name === 'gco').map((c) => c.args[0]).join() === 'lighter,source-over');
  check('couleurs glow puis core',
    calls.filter((c) => c.name === 'strokeStyle').map((c) => c.args[0]).join() === '#ff00ff,#ff2040');

  // Coordonnées : chaque moveTo/lineTo = origin + joint*scale.
  const pts = calls.filter((c) => c.name === 'moveTo' || c.name === 'lineTo').map((c) => c.args);
  const s = defaultSkeleton();
  const expected = (id) => [ORIGIN.x + s[id].x * SCALE, ORIGIN.y + s[id].y * SCALE];
  check('coordonnées = origin + joint*scale',
    pts.every(([x, y]) => JOINT_IDS.some((id) => {
      const [ex, ey] = expected(id); return x === ex && y === ey;
    })));
  // La tête n'est pas un segment : elle est dessinée par arc (déjà vérifié).
  const segIds = JOINT_IDS.filter((id) => id !== 'head');
  check('toutes les articulations à segments projetées',
    segIds.every((id) => pts.some(([x, y]) => x === expected(id)[0] && y === expected(id)[1])),
    segIds.filter((id) => !pts.some(([x, y]) => x === expected(id)[0] && y === expected(id)[1])).join());
  const footL = expected('footL');
  check('point footL projeté correctement',
    pts.some(([x, y]) => x === footL[0] && y === footL[1]), JSON.stringify(footL));

  // glowBlur par défaut (RENDER.glowBlur = 24) quand absent du style.
  calls.length = 0;
  drawSkeleton(ctx, defaultSkeleton(), { ...style, glowBlur: undefined });
  check('glowBlur par défaut = RENDER.glowBlur',
    calls.some((c) => c.name === 'shadowBlur' && c.args[0] === 24));
}

rmSync(out, { recursive: true, force: true });

console.log(failures === 0 ? '\nSKELETON UNIT: PASS' : `\nSKELETON UNIT: FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);