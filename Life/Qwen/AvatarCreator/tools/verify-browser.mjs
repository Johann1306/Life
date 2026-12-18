// Vérification navigateur headless (Edge) : console + screenshots.
// Usage : node tools/verify-browser.mjs <phase> [url] [nbShots] [keys]
//   <phase>   : nom de la phase (ex: P1) — préfixe les screenshots
//   [url]     : défaut http://localhost:3000/
//   [nbShots] : défaut 3 (t=1s, 3s, 6s pour capter l'animation)
//   [keys]    : touches envoyées avant la 2e prise (ex: "w" ou "Space")
import puppeteer from 'puppeteer-core';
import fs from 'fs';
import path from 'path';

const phase = process.argv[2] || 'phase';
const url = process.argv[3] || 'http://localhost:3000/';
const nbShots = Math.min(Number(process.argv[4] || 3), 3);
const keys = (process.argv[5] || '').split(',').map((s) => s.trim()).filter(Boolean);
const outDir = path.resolve('screenshots');
fs.mkdirSync(outDir, { recursive: true });

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });

const errors = [];
const warnings = [];
page.on('console', (msg) => {
  const t = msg.type();
  if (t === 'error') errors.push(msg.text());
  else if (t === 'warning') warnings.push(msg.text());
});
page.on('pageerror', (err) => errors.push('PAGEERROR: ' + err.message));
page.on('requestfailed', (req) => errors.push('REQ FAILED: ' + req.url() + ' ' + (req.failure()?.errorText || '')));

await page.goto(url, { waitUntil: 'networkidle0', timeout: 30000 }).catch((e) => errors.push('GOTO: ' + e.message));

const shots = [];
const waits = [1000, 3000, 6000];
for (let i = 0; i < nbShots; i++) {
  await new Promise((r) => setTimeout(r, i === 0 ? waits[0] : waits[i] - waits[i - 1]));
  if (i === 1 && keys.length) {
    for (const k of keys) await page.keyboard.press(k.length === 1 ? `Key${k.toUpperCase()}` : k);
  }
  const file = path.join(outDir, `${phase}-${i + 1}.png`);
  await page.screenshot({ path: file });
  shots.push(file);
}

// état de la scène si exposée
const sceneInfo = await page.evaluate(() => {
  const c = document.querySelector('canvas');
  return { canvas: !!c, canvasSize: c ? [c.width, c.height] : null, title: document.title };
});

await browser.close();

const report = { phase, url, errors, warnings, shots, sceneInfo };
fs.writeFileSync(path.join(outDir, `${phase}-report.json`), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(errors.length ? 1 : 0);