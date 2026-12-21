/**
 * Capture visuelle pour la boucle de dev.
 * Lance l'appli (build prod + vite preview), ouvre un navigateur headless,
 * envoie des entrées optionnelles et prend N screenshots à des instants donnés.
 *
 * Usage :
 *   node tests/visual-capture.mjs [options]
 *
 * Options :
 *   --times 500,1500,2500     instants (ms après chargement) d'un screenshot ; défaut 1000
 *   --keys "d,d,w,ArrowUp"    touches envoyées, une capture après chacune (séparateur ',')
 *   --hold 300                délai (ms) entre l'envoi d'une touche et sa capture
 *   --out dossier             dossier de sortie ; défaut tests/reports/visual
 *   --no-build               saute `npm run build` (utilise le build existant)
 *
 * Sortie : un PNG par capture dans --out (shot-01.png, key-d-01.png, ...) + un
 * resume JSON (console/page errors incluses) dans --out/report.json.
 * Exit code 0 si la page charge sans console.error/pageerror, 1 sinon.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// --- parsing des options ---------------------------------------------------
const argv = process.argv.slice(2);
const opt = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def;
};
const flag = (name) => argv.includes(`--${name}`);

const times = opt('times', '1000').split(',').map(Number);
const keys = opt('keys', '').split(',').map((s) => s.trim()).filter(Boolean);
const hold = Number(opt('hold', '300'));
const outDir = join(root, opt('out', 'tests/reports/visual'));
const noBuild = flag('no-build');

mkdirSync(outDir, { recursive: true });

// --- navigateur -------------------------------------------------------------
const candidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`,
];
const executablePath = candidates.find((p) => p && existsSync(p));
if (!executablePath) {
  console.error('FAIL: aucun Chrome/Edge trouvé. Définissez CHROME_PATH.');
  process.exit(1);
}

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let server;
let browser;
const consoleErrors = [];
const pageErrors = [];
const captures = [];

const shot = async (name) => {
  const file = join(outDir, `${String(captures.length + 1).padStart(2, '0')}-${name}.png`);
  await page.screenshot({ path: file });
  captures.push(file);
  console.log(`capture: ${file}`);
};

let page;
try {
  if (!noBuild) {
    console.log('build (npm run build)...');
    const { execFileSync } = await import('node:child_process');
    execFileSync(npm, ['run', 'build'], { cwd: root, stdio: 'inherit', shell: true });
  }

  server = spawn(npm, ['run', 'preview', '--', '--port', '4173', '--strictPort'], {
    cwd: root, stdio: 'ignore', windowsHide: true, shell: true,
  });

  // attente du serveur
  let up = false;
  for (let i = 0; i < 60 && !up; i++) {
    await sleep(500);
    try {
      const res = await fetch('http://localhost:4173/');
      up = res.ok;
    } catch { /* pas encore prêt */ }
  }
  if (!up) throw new Error('vite preview ne répond pas sur http://localhost:4173/');

  browser = await puppeteer.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--window-size=1400,900'],
  });
  page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 900 });
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  await page.goto('http://localhost:4173/', { waitUntil: 'networkidle0', timeout: 30000 });
  const t0 = Date.now();

  // captures à instants donnés (ms après chargement)
  for (const t of times) {
    const wait = t - (Date.now() - t0);
    if (wait > 0) await sleep(wait);
    await shot(`t${t}`);
  }

  // captures après chaque touche
  for (const key of keys) {
    await page.keyboard.press(key);
    await sleep(hold);
    await shot(`key-${key.replace(/[^a-zA-Z0-9]/g, '_')}`);
  }
} catch (e) {
  console.error('FAIL:', e.message);
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) { try { server.kill(); } catch { /* déjà mort */ } }
}

const report = {
  executablePath,
  consoleErrors,
  pageErrors,
  captures,
  verdict: consoleErrors.length === 0 && pageErrors.length === 0 && captures.length > 0 ? 'CLEAN' : 'ERRORS',
};
writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(report.verdict === 'CLEAN' ? 0 : 1);