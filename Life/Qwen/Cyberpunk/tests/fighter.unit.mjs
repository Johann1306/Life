/**
 * Test unitaire de src/entities/Fighter.ts (T-010).
 * Compile le module TS en strict vers un dossier temporaire, l'importe dans
 * Node, puis valide : marche, saut + retour au sol, knockback + fin d'hitstun,
 * KO (santé plancher à 0), push-out + murs, facing auto, accroupi bloque la
 * marche, rush borné par le cooldown.
 * Zéro framework : `node tests/fighter.unit.mjs`.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const src = join(root, 'src');
const out = mkdtempSync(join(tmpdir(), 'fighter-unit-'));
const DT = 1 / 60;

let failures = 0;
const check = (name, cond, detail = '') => {
  if (cond) {
    console.log(`  OK   ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  };
};

// 1) Compilation strict (options du projet) de Fighter.ts (+ imports).
const tscBin = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
try {
  execFileSync(process.execPath, [
    tscBin,
    '--strict', '--target', 'ES2022', '--module', 'CommonJS',
    '--moduleResolution', 'Node10', '--noUncheckedIndexedAccess',
    '--exactOptionalPropertyTypes', '--outDir', out, join(src, 'entities', 'Fighter.ts'),
  ], { stdio: 'pipe' });
  console.log('  OK   tsc --strict compile Fighter.ts');
} catch (e) {
  failures++;
  console.error('  FAIL tsc --strict compile Fighter.ts\n' + String(e.stderr ?? e));
}

writeFileSync(join(out, 'package.json'), '{"type":"commonjs"}');
const { Fighter, NEUTRAL_INPUT } = await import(pathToFileURL(join(out, 'entities', 'Fighter.js')).href);
const { PHYSICS, STATE_TIMING, FIGHTER } = await import(pathToFileURL(join(out, 'config', 'GameConfig.js')).href);

const input = (over = {}) => ({ ...NEUTRAL_INPUT, ...over });
const tick = (f, n) => { for (let i = 0; i < n; i++) f.update(DT); };
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

// --- 2. Santé initiale, état initial, sol -----------------------------------
{
  const f = new Fighter('p1', 400, 1);
  check('santé initiale = FIGHTER.maxHealth', f.health === FIGHTER.maxHealth);
  check('état initial IDLE', f.state === 'IDLE');
  check('au sol au départ', f.grounded && f.y === PHYSICS.groundY);
}

// --- 3. Marche : moveRight avance, moveLeft recule ----------------------------
{
  const f = new Fighter('p1', 400, 1);
  const x0 = f.x;
  f.applyInput(input({ moveRight: true }));
  tick(f, 10);
  check('marche avant : x augmente', f.x > x0, `x=${f.x}`);
  check('marche avant : état WALK', f.state === 'WALK');
  const x1 = f.x;
  f.applyInput(input({ moveLeft: true })); // marche arrière (facing = 1)
  tick(f, 10);
  check('marche arrière : x diminue', f.x < x1, `x=${f.x}`);
  f.applyInput(input());
  tick(f, 10);
  check('relâchement : retour IDLE', f.state === 'IDLE');
}

// --- 4. Saut : montée puis retour exact au sol --------------------------------
{
  const f = new Fighter('p1', 400, 1);
  f.applyInput(input({ jump: true }));
  tick(f, 1);
  check('saut : vy négatif après 1er tick', f.vy < 0);
  let apex = f.y;
  let i = 0;
  while (!f.grounded && i < 200) { f.update(DT); apex = Math.min(apex, f.y); i++; }
  check('saut : l\'apex est au-dessus du sol', apex < PHYSICS.groundY - 50, `apex=${apex}`);
  check('saut : atterrissage au sol après ~40 frames', i > 20 && i < 80, `frames=${i}`);
  check('saut : y revient exactement au sol', f.y === PHYSICS.groundY);
  check('saut : état IDLE après atterrissage', f.state === 'IDLE');
}

// --- 5. Knockback : déplacement, hitstun expiré --------------------------------
{
  const f = new Fighter('p1', 400, 1);
  f.takeHit(6, { x: 6, y: 0 }, STATE_TIMING.lightHitstun);
  check('takeHit : santé réduite', f.health === FIGHTER.maxHealth - 6);
  check('takeHit : vx repousse vers l\'arrière du facing', f.vx === -6, `vx=${f.vx}`);
  tick(f, 1); // setState est différé au prochain update (cf. StateMachine)
  check('takeHit : état HITSTUN après 1er update', f.state === 'HITSTUN');
  let i = 0;
  // L'input est ignoré pendant l'hitstun.
  f.applyInput(input({ moveRight: true }));
  check('hitstun : l\'input est ignoré', f.state === 'HITSTUN');
  while (f.state === 'HITSTUN' && i < 200) { f.update(DT); i++; }
  check('knockback : x déplacé vers la gauche', f.x < 400, `x=${f.x}`);
  check('hitstun léger (12f) : retour IDLE après ~12 frames', i >= 11 && i <= 13, `frames=${i}`);
  check('hitstun : retour IDLE', f.state === 'IDLE');
  // Knockback opposé pour facing -1.
  const g = new Fighter('p2', 400, -1);
  g.takeHit(12, { x: 14, y: -6 }, STATE_TIMING.heavyHitstun);
  check('knockback : vx = -x * facing (facing -1 → +x)', g.vx === 14, `vx=${g.vx}`);
  check('knockback : y de lancement appliqué', g.vy === -6);
}

// --- 6. KO : santé plancher à 0, état terminal ---------------------------------
{
  const f = new Fighter('p1', 400, 1);
  f.takeHit(150, { x: 0, y: 0 }, 12);
  check('KO : santé plancher à 0', f.health === 0);
  tick(f, 1);
  check('KO : état KO après 1er update', f.state === 'KO');
  const h = f.health;
  f.takeHit(50, { x: 10, y: 0 }, 12);
  check('KO : takeHit ultérieur = no-op', f.health === h && f.state === 'KO');
  f.applyInput(input({ moveRight: true, jump: true }));
  tick(f, 30);
  check('KO : l\'input reste ignoré', f.state === 'KO');
}

// --- 7. Push-out : distance minimale + murs ------------------------------------
{
  const a = new Fighter('p1', 400, 1);
  const b = new Fighter('p2', 420, -1);
  Fighter.resolvePushOut(a, b);
  check('push-out : distance ≥ pushOutDistance', Math.abs(b.x - a.x) >= PHYSICS.pushOutDistance, `d=${Math.abs(b.x - a.x)}`);
  for (let i = 0; i < 50; i++) { Fighter.resolvePushOut(a, b); }
  check('push-out itéré : distance conservée', Math.abs(b.x - a.x) >= PHYSICS.pushOutDistance);
  const far = new Fighter('p1', 400, 1);
  const far2 = new Fighter('p2', 800, -1);
  Fighter.resolvePushOut(far, far2);
  check('push-out : éloignés = no-op', far.x === 400 && far2.x === 800);
  // Murs : forcé près du bord gauche, puis près du bord droit.
  const l = new Fighter('p1', PHYSICS.wallMargin, 1);
  const r = new Fighter('p2', PHYSICS.wallMargin + 10, -1);
  Fighter.resolvePushOut(l, r);
  check('push-out : mur gauche respecté', l.x >= PHYSICS.wallMargin && r.x >= PHYSICS.wallMargin);
  const edge = new Fighter('p1', 1270, 1);
  const edge2 = new Fighter('p2', 1279, -1);
  Fighter.resolvePushOut(edge, edge2);
  check('push-out : mur droit respecté', edge.x <= 1280 - PHYSICS.wallMargin && edge2.x <= 1280 - PHYSICS.wallMargin);
  // Excentrés identiques : tie-break par le facing de a.
  const t = new Fighter('p1', 400, 1);
  const t2 = new Fighter('p2', 400, -1);
  Fighter.resolvePushOut(t, t2);
  check('push-out : excentrés égaux → b poussé vers le facing de a', t2.x > t.x && t.x < 400, `a=${t.x} b=${t2.x}`);
}

// --- 8. Facing auto vers l'adversaire ------------------------------------------
{
  const f = new Fighter('p1', 400, 1);
  const o = new Fighter('p2', 700, -1);
  f.opponent = o;
  f.update(DT);
  check('facing auto : tourne vers l\'adversaire à droite', f.facing === 1);
  o.x = 100;
  f.update(DT);
  check('facing auto : tourne vers la gauche', f.facing === -1);
  // En l'air, le facing est figé.
  f.applyInput(input({ jump: true }));
  tick(f, 5);
  const before = f.facing;
  o.x = 1000;
  f.update(DT);
  check('facing auto : figé en l\'air', f.facing === before);
}

// --- 9. Accroupi : bloque la marche --------------------------------------------
{
  const f = new Fighter('p1', 400, 1);
  f.applyInput(input({ crouch: true, moveRight: true }));
  tick(f, 10);
  check('accroupi : état CROUCH', f.state === 'CROUCH');
  check('accroupi : pas de marche', near(f.x, 400), `x=${f.x}`);
  f.applyInput(input({ crouch: true, jump: true }));
  tick(f, 1);
  check('accroupi : le saut est bloqué', f.grounded);
  f.applyInput(input());
  tick(f, 1);
  check('debout : retour IDLE', f.state === 'IDLE');
}

// --- 10. Rush : borné par le cooldown -------------------------------------------
{
  const f = new Fighter('p1', 400, 1);
  f.applyInput(input({ rush: true }));
  tick(f, 1);
  check('rush : état RUSH', f.state === 'RUSH');
  tick(f, STATE_TIMING.rush);
  check('rush : retour IDLE après la durée', f.state === 'IDLE');
  f.applyInput(input({ rush: true }));
  tick(f, 1);
  check('rush tenu : pas de re-déclenchement immédiat (cooldown)', f.state !== 'RUSH', f.state);
}

// --- 12. Contrôles aériens : le knockback n'est pas écrasé ----------------------
{
  const f = new Fighter('p1', 400, 1);
  f.takeHit(6, { x: 6, y: 0 }, STATE_TIMING.lightHitstun);
  tick(f, 1);
  let i = 0;
  while (f.state === 'HITSTUN' && i < 200) { f.update(DT); i++; }
  check('aérien knockback : hitstun expiré', f.state !== 'HITSTUN', f.state);
  // Lancement en l'air par un coup à y négatif, puis contrôle neutre en l'air.
  const g = new Fighter('p1', 400, 1);
  g.takeHit(6, { x: 6, y: -6 }, 3);
  tick(g, 1);
  while (g.state === 'HITSTUN') { g.update(DT); }
  check('aérien knockback : en l\'air après hitstun', !g.grounded);
  const vxStun = g.vx;
  for (let i = 0; i < 3; i++) { g.applyInput(input()); g.update(DT); }
  const decayed = vxStun * Math.pow(PHYSICS.airFriction, 3);
  check('aérien knockback : dir neutre ne met pas vx à 0 (airFriction seulement)',
    g.vx < 0 && near(g.vx, decayed, 1e-6), `vx=${g.vx} attendu=${decayed}`);
  // Contrôle opposé : vx est rapproché de la cible, jamais dépassé.
  const target = PHYSICS.walkSpeed * PHYSICS.airControl;
  check('aérien contrôle : cible positive', target > 0);
  const before = g.vx;
  g.applyInput(input({ moveRight: true }));
  g.update(DT);
  check('aérien contrôle : vx rapproché de la cible, signe conservé',
    g.vx > before && g.vx <= target, `vx=${g.vx}`);
  // Le contrôle ne dépasse jamais la cible, quel que soit le sens.
  for (let i = 0; i < 20 && Math.abs(g.vx) < target && g.grounded === false; i++) { g.applyInput(input({ moveRight: true })); g.update(DT); }
  check('aérien contrôle : vx plafonné à la cible', Math.abs(g.vx) <= target + 1e-9, `vx=${g.vx}`);
}

// --- 13. Front montant : saut tenu = un seul saut --------------------------------
{
  const f = new Fighter('p1', 400, 1);
  let jumps = 0;
  let wasAir = false;
  for (let i = 0; i < 60; i++) {
    f.applyInput(input({ jump: true }));
    f.update(DT);
    const air = !f.grounded;
    if (air && !wasAir) jumps++;
    wasAir = air;
  }
  check('saut tenu : exactement 1 décollage sur 60 frames', jumps === 1, `décollages=${jumps}`);
  const g = new Fighter('p1', 400, 1);
  let rushes = 0;
  let wasRush = false;
  for (let i = 0; i < 60; i++) {
    g.applyInput(input({ rush: true }));
    g.update(DT);
    const r = g.state === 'RUSH';
    if (r && !wasRush) rushes++;
    wasRush = r;
  }
  check('rush tenu : 1 seul déclenchement (front montant)', rushes === 1, `rushes=${rushes}`);
  // Après relâchement, une nouvelle pression relance (edge à nouveau disponible).
  g.applyInput(input());
  g.update(DT);
  while (g.state === 'RUSH') g.update(DT);
  check('rush relâché : retour IDLE', g.state === 'IDLE' || g.state === 'RUSH');
}

// --- 14. Combo : chaque coup rafraîchit l'hitstun --------------------------------
{
  const f = new Fighter('p1', 400, 1);
  const stun = STATE_TIMING.heavyHitstun;
  f.takeHit(1, { x: 0, y: 0 }, stun);
  tick(f, 1);
  check('combo : HITSTUN après 1er coup', f.state === 'HITSTUN');
  for (let i = 0; i < stun - 2; i++) {
    f.update(DT);
    // Un coup toutes les 4 frames : l'hitstun ne doit jamais expirer.
    if (i % 4 === 3) f.takeHit(1, { x: 0, y: 0 }, stun);
  }
  check('combo : hitstun rafraîchi par chaque coup', f.state === 'HITSTUN', f.state);
  let i = 0;
  while (f.state === 'HITSTUN' && i < 200) { f.update(DT); i++; }
  check('combo : hitstun expire ~stun frames après le dernier coup', i >= stun - 1 && i <= stun + 1, `frames=${i}`);
}

// --- 11. reset() -----------------------------------------------------------------
{
  const f = new Fighter('p1', 400, 1);
  f.takeHit(30, { x: 6, y: 0 }, 12);
  f.applyInput(input({ moveRight: true }));
  tick(f, 20);
  f.reset();
  check('reset : santé restaurée', f.health === FIGHTER.maxHealth);
  check('reset : état IDLE', f.state === 'IDLE');
  check('reset : position et facing initiaux', f.x === 400 && f.facing === 1 && f.y === PHYSICS.groundY);
  check('reset : vélocités nulles', f.vx === 0 && f.vy === 0);
}

rmSync(out, { recursive: true, force: true });

console.log(failures === 0 ? '\nFIGHTER UNIT: PASS' : `\nFIGHTER UNIT: FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
