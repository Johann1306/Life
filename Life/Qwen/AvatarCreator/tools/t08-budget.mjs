// T08 : mesure des budgets perf (draw calls, triangles, instances, mémoire, FPS) en headless Edge.
import puppeteer from 'puppeteer-core';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto('http://localhost:3000/', { waitUntil: 'networkidle0', timeout: 30000 });
await new Promise((r) => setTimeout(r, 3000));

const result = await page.evaluate(async () => {
  const sc = window.__scenery;
  const r = sc.renderer.renderer;
  r.info.autoReset = false; // T08 : info réinitialisé par chaque render() (post-process) -> mesure manuelle
  const snap = () => ({ calls: r.info.render.calls, tris: r.info.render.triangles, geo: r.info.memory.geometries, tex: r.info.memory.textures });
  const frame = () => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
  r.info.reset(); await frame();
  const oneFrame = snap(); // calls/tris d'UNE frame complète (scène + post-process)
  const baseline = oneFrame;
  const counts = {
    forest: sc.forest?.count ?? null,
    groundcover: sc.groundcover?.counts ?? null,
    skyPuffs: sc.sky?.puffCount ?? null,
  };
  // FPS sur ~3 s
  const t0 = performance.now();
  let frames = 0;
  await new Promise((res) => {
    const loop = () => { frames++; if (performance.now() - t0 < 3000) requestAnimationFrame(loop); else res(); };
    requestAnimationFrame(loop);
  });
  const fps = frames / ((performance.now() - t0) / 1000);
  // 5 régénérations : fuite mémoire ?
  r.info.reset(); await frame();
  const before = snap();
  for (let i = 0; i < 5; i++) {
    sc.forest?.regenerate?.(1);
    sc.groundcover?.regenerate?.(1);
    sc.mountains?.regenerate?.(1);
    sc.sky?.setSeed?.(1);
    await new Promise((res) => setTimeout(res, 100));
  }
  await new Promise((res) => setTimeout(res, 500));
  r.info.reset(); await frame();
  const after = snap();
  // T08 : décomposition des draw calls — sans foule, sans décor
  const vis = (obj, v) => { if (obj) obj.traverse((o) => { o.visible = v; }); };
  const crowdRoot = sc.crowd?.group || sc.crowd?.mesh || null;
  let crowdCalls = null;
  if (crowdRoot) { vis(crowdRoot, false); r.info.reset(); await frame(); crowdCalls = r.info.render.calls; vis(crowdRoot, true); }
  const sceneryRoots = [sc.terrain?.mesh, sc.forest?.group || sc.forest?.mesh, sc.groundcover?.group, sc.sky?.group, sc.mountains?.group].filter(Boolean);
  sceneryRoots.forEach((g) => vis(g, false));
  r.info.reset(); await frame();
  const noSceneryCalls = r.info.render.calls;
  sceneryRoots.forEach((g) => vis(g, true));
  r.info.reset(); await frame();
  const restored = r.info.render.calls;
  // nb d'objets visibles dans la scène
  let visibleMeshes = 0, instancedMeshes = 0;
  sc.scene.traverse((o) => { if (o.isMesh && o.visible) { visibleMeshes++; if (o.isInstancedMesh) instancedMeshes++; } });
  return { baseline, counts, fps: Math.round(fps * 10) / 10, before, after, crowdCalls, noSceneryCalls, restored, visibleMeshes, instancedMeshes };
});

console.log(JSON.stringify({ errors, ...result }, null, 2));
await browser.close();