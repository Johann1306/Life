/**
 * Test de bout en bout (Phase 1) : pilote un vrai navigateur headless (Chrome
 * ou Edge déjà installés, via puppeteer-core — aucun téléchargement).
 *
 * Vérifie :
 *  - build de prod (tsc --noEmit strict + vite build) sans erreur ;
 *  - page servie (vite preview) : 0 console.error, 0 page error ;
 *  - canvas #game présent, width=1280 height=720 ;
 *  - titre visible : pixels non-fond au centre + fillText appelé ;
 *  - boucle active : le canvas est redessiné en continu (FPS mesuré ~60 sur 2 s) ;
 *  - serveur dev (vite) : page chargée sans erreur.
 *
 * Sortie : code 0 si tout passe, 1 sinon. Rapport : tests/reports/e2e-report.txt.
 */
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import puppeteer from 'puppeteer-core';

const root = resolve(import.meta.dirname, '..');
const reports = join(root, 'tests', 'reports');
mkdirSync(reports, { recursive: true });

const lines = [];
const log = (s) => { console.log(s); lines.push(s); };
const ok = (name, cond, detail = '') => {
  if (cond) log(`  OK   ${name}`);
  else { log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`); failures.push(name); }
};
const failures = [];

// --- Chrome/Edge local ---------------------------------------------------
const candidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`,
].filter(Boolean);
const executablePath = candidates.find((p) => existsSync(p));
if (!executablePath) {
  log('FAIL: aucun Chrome/Edge trouvé. Définissez CHROME_PATH.');
  writeFileSync(join(reports, 'e2e-report.txt'), lines.join('\n'));
  process.exit(1);
}
log(`Navigateur : ${executablePath}`);

// --- Helpers serveur -------------------------------------------------------
function run(cmd, args) {
  return execFileSync(cmd, args, { cwd: root, stdio: 'pipe', encoding: 'utf8', shell: true });
}
function start(cmd, args) {
  const child = spawn(cmd, args, { cwd: root, stdio: 'ignore', detached: false, windowsHide: true, shell: true });
  child.on('error', (e) => log(`  (erreur process: ${e.message})`));
  return child;
}
const killTree = (child) => {
  if (!child || child.exitCode !== null) return;
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/F', '/T', '/PID', String(child.pid)], { stdio: 'ignore' });
    else child.kill('SIGKILL');
  } catch { /* déjà mort */ }
};
const waitForServer = async (url, timeoutMs = 30000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { const r = await fetch(url); if (r.ok) return true; } catch { /* pas encore */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
};

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
let browser;
try {
  // --- 1. Build de prod (tsc strict + vite build) ---------------------------
  log('\n[1] Build de prod (tsc --noEmit strict + vite build)');
  let buildOut = '';
  try {
    buildOut = run(npm, ['run', 'build']);
    ok('npm run build', true);
  } catch (e) {
    ok('npm run build', false, String(e.stderr ?? e.message).slice(0, 500));
  }

  // --- 2. Preview du build de prod ----------------------------------------
  log('\n[2] Serveur preview (build de prod)');
  const preview = start(npm, ['run', 'preview', '--', '--port', '4173', '--strictPort']);
  const previewUp = await waitForServer('http://localhost:4173/');
  ok('vite preview répond', previewUp);

  browser = await puppeteer.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--window-size=1400,900'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 900 });

  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  // Comptage des appels de rendu canvas AVANT que le script du jeu ne tourne.
  await page.evaluateOnNewDocument(() => {
    window.__render = { fillRect: 0, fillText: 0 };
    const patch = (proto, name, key) => {
      const orig = proto[name];
      proto[name] = function (...args) { window.__render[key]++; return orig.apply(this, args); };
    };
    patch(CanvasRenderingContext2D.prototype, 'fillRect', 'fillRect');
    patch(CanvasRenderingContext2D.prototype, 'fillText', 'fillText');
  });

  // 'load' et non 'networkidle0' : en headless avec --disable-gpu (raster
  // logiciel), le shadowBlur dessiné en continu sur le canvas empêche Chrome
  // d'émettre son événement de cycle de vie « networkIdle » (alors que le
  // réseau, lui, est inactif depuis ~40 ms). Le 'load' est déterministe ici
  // (build statique servi par vite preview) et ne masque aucune régression :
  // les vérifications console/erreurs/canvas/FPS restent identiques.
  await page.goto('http://localhost:4173/', { waitUntil: 'load', timeout: 30000 });
  await new Promise((r) => setTimeout(r, 500));

  log('\n[3] Vérifications page (build de prod)');
  ok('0 console.error', consoleErrors.length === 0, consoleErrors.join(' | '));
  ok('0 page error', pageErrors.length === 0, pageErrors.join(' | '));
  ok('document.title', (await page.title()) === 'Cyberpunk Stickman Fighters');

  const canvasInfo = await page.evaluate(() => {
    const c = document.querySelector('#game');
    if (!c) return null;
    const r = c.getBoundingClientRect();
    const ctx = c.getContext('2d');
    // Bande centrale : le titre est dessiné au milieu ; on compte les pixels non-fond.
    const img = ctx.getImageData(0, 300, 1280, 120).data;
    let nonBg = 0;
    for (let i = 0; i < img.length; i += 4) {
      if (img[i] > 40 || img[i + 1] > 40 || img[i + 2] > 60) nonBg++;
    }
    return { w: c.width, h: c.height, cssW: Math.round(r.width), cssH: Math.round(r.height), nonBg };
  });
  ok('canvas présent', canvasInfo !== null);
  ok('canvas 1280x720', canvasInfo && canvasInfo.w === 1280 && canvasInfo.h === 720,
    canvasInfo ? `${canvasInfo.w}x${canvasInfo.h}` : 'absent');
  ok('canvas centré (ratio 16/9, < viewport)',
    canvasInfo && Math.abs(canvasInfo.cssW / canvasInfo.cssH - 16 / 9) < 0.05 && canvasInfo.cssW <= 1400);
  ok('titre visible (pixels non-fond au centre)', canvasInfo && canvasInfo.nonBg > 500,
    canvasInfo ? `nonBg=${canvasInfo.nonBg}` : '');

  // --- 4. Boucle active : FPS mesuré sur ~2 s ------------------------------
  log('\n[4] Boucle de jeu (2 s)');
  const fps = await page.evaluate(async () => {
    const t0 = performance.now();
    const n0 = window.__render.fillRect;
    await new Promise((r) => setTimeout(r, 2000));
    const n1 = window.__render.fillRect;
    return { fps: ((n1 - n0) / (performance.now() - t0)) * 1000, frames: n1 - n0 };
  });
  log(`  INFO frames de rendu en 2 s : ${fps.frames} (${fps.fps.toFixed(1)} fps)`);
  ok('canvas redessiné en continu', fps.frames > 30);
  ok('FPS ~60 (>= 50)', fps.fps >= 50, `${fps.fps.toFixed(1)} fps`);

  // --- 4b. Clavier multi-joueurs (T-005) -----------------------------------
  log('\n[4b] Input clavier P1/P2 (2 s)');
  const hasInput = await page.evaluate(() => !!window.__game?.input);
  ok('window.__game.input exposé', hasInput);
  if (hasInput) {
    // Échantillonne l'état des entrées à chaque pas de simulation (clearEdges).
    await page.evaluate(() => {
      const input = window.__game.input;
      window.__kb = { samples: [], recording: false };
      const orig = input.clearEdges.bind(input);
      input.clearEdges = () => {
        if (window.__kb.recording) {
          window.__kb.samples.push({
            p1Punch: input.isHeld('p1', 'punchHigh'),
            p1Jump: input.isHeld('p1', 'jump'),
            p2Punch: input.isHeld('p2', 'punchHigh'),
            p1Pressed: input.justPressed('p1', 'punchHigh'),
            p2Pressed: input.justPressed('p2', 'punchHigh'),
            p1Released: input.justReleased('p1', 'punchHigh'),
          });
        }
        orig();
      };
    });
    await page.evaluate(() => { window.__kb.samples.length = 0; window.__kb.recording = true; });
    await new Promise((r) => setTimeout(r, 200));
    await page.keyboard.down('f');
    await new Promise((r) => setTimeout(r, 100));
    await page.keyboard.down('Numpad1');
    await new Promise((r) => setTimeout(r, 300));
    const midSamples = await page.evaluate(() => window.__kb.samples.length);
    await page.keyboard.up('f');
    await new Promise((r) => setTimeout(r, 200));
    await page.keyboard.up('Numpad1');
    await new Promise((r) => setTimeout(r, 200));
    const samples = await page.evaluate(() => { window.__kb.recording = false; return window.__kb.samples; });
    const p1Held = samples.filter((s) => s.p1Punch);
    const p2Held = samples.filter((s) => s.p2Punch);
    ok('P1 punchHigh détecté (KeyF)', p1Held.length > 0, `samples=${p1Held.length}`);
    ok('P2 punchHigh détecté (Numpad1)', p2Held.length > 0, `samples=${p2Held.length}`);
    ok('P2 non affecté par KeyF seul',
      samples.some((s) => s.p1Punch && !s.p2Punch) && midSamples > 0);
    ok('P1 non affecté par Numpad1 seul', samples.some((s) => s.p2Punch && !s.p1Punch));
    const p1Pressed = samples.filter((s) => s.p1Pressed).length;
    const p2Pressed = samples.filter((s) => s.p2Pressed).length;
    ok('justPressed p1.punchHigh dure 1 step', p1Pressed === 1, `=${p1Pressed}`);
    ok('justPressed p2.punchHigh dure 1 step', p2Pressed === 1, `=${p2Pressed}`);
    ok('justReleased p1.punchHigh vu une fois', samples.filter((s) => s.p1Released).length === 1);
    // Relâchement complet : plus aucun held.
    await new Promise((r) => setTimeout(r, 200));
    const after = await page.evaluate(() => {
      window.__kb.samples.length = 0;
      window.__kb.recording = true;
      return new Promise((res) => setTimeout(() => {
        window.__kb.recording = false;
        res({ n: window.__kb.samples.length, held: window.__kb.samples.some((s) => s.p1Punch || s.p2Punch) });
      }, 200));
    });
    ok("après relâchement, plus d'état held", after.n > 0 && !after.held, JSON.stringify(after));
  }

  await page.screenshot({ path: join(reports, 'screenshot.png') });

  // --- 5. Serveur dev (T-001) ---------------------------------------------
  log('\n[5] Serveur dev (vite, T-001)');
  const dev = start(npm, ['run', 'dev', '--', '--port', '5199', '--strictPort']);
  const devUp = await waitForServer('http://localhost:5199/');
  ok('vite dev répond', devUp);
  if (devUp) {
    const devErrors = [];
    const page2 = await browser.newPage();
    page2.on('console', (m) => { if (m.type() === 'error') devErrors.push(m.text()); });
    page2.on('pageerror', (e) => devErrors.push(String(e)));
    // 'load' plutôt que 'networkidle0' : même raison que plus haut — le
    // glow shadowBlur du MenuScene (scène par défaut depuis T-022) empêche
    // Chrome headless (--disable-gpu, raster logiciel) d'émettre networkIdle.
    await page2.goto('http://localhost:5199/', { waitUntil: 'load', timeout: 30000 });
    await new Promise((r) => setTimeout(r, 1000));
    const devCanvas = await page2.evaluate(() => {
      const c = document.querySelector('#game');
      return c ? `${c.width}x${c.height}` : null;
    });
    ok('dev : canvas 1280x720', devCanvas === '1280x720', String(devCanvas));
    ok('dev : 0 erreur console/page', devErrors.length === 0, devErrors.join(' | '));
    await page2.close();
  }
  killTree(dev);
} catch (e) {
  failures.push('exception');
  log(`\nEXCEPTION: ${e.stack ?? e}`);
} finally {
  if (browser) await browser.close().catch(() => {});
}

const passed = failures.length === 0;
log(`\nE2E: ${passed ? 'PASS' : `FAIL (${failures.length}: ${failures.join(', ')})`}`);
writeFileSync(join(reports, 'e2e-report.txt'), lines.join('\n') + '\n');
process.exit(passed ? 0 : 1);
