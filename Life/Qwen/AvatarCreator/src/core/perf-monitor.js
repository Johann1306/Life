// P100 : moniteur de performance "qualité premium" (FPS, mémoire, rendu, scène, alertes).
// Module autonome, zéro dépendance. N'altère JAMAIS le rendu : il lit des compteurs existants.
//
// Comptage fiable malgré le post-process : PixelRenderer rend 2 fois par frame (scène + quad)
// et renderer.info est réinitialisé à chaque render() -> calls vaudrait 1. On passe donc en
// info.autoReset = false et le moniteur lit / remet les compteurs une fois par frame, via
// perfMonitor.frame() appelé APRÈS renderer.render() dans la boucle principale.

const DEFAULTS = {
  enabled: true,
  collapsed: false,
  position: 'top-right', // 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left'
  updateHz: 3,            // fréquence de mise à jour de l'affichage (lisibilité)
  historySeconds: 60,     // longueur du sparkline (échantillons = 1 par seconde)
  fpsWarn: 30,            // en dessous : alerte (soutenue sur 3 s)
  fpsBad: 15,             // en dessous : alerte forte
  heapWarnRatio: 0.8,     // heap utilisé > 80 % de la limite : alerte
  geometryGrowthWindow: 20, // secondes : détection de croissance continue des géométries
};

const COLORS = { ok: '#7dd37d', warn: '#e0a458', bad: '#e05858', dim: '#8a8fa3', text: '#cfd2dc' };

const CSS = `
#perf-monitor{position:fixed;z-index:10001;min-width:236px;max-width:280px;background:rgba(14,14,20,.82);
  color:${COLORS.text};font:11px/1.45 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  border:1px solid rgba(255,255,255,.08);border-radius:8px;box-shadow:0 6px 24px rgba(0,0,0,.45);
  backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);user-select:none;overflow:hidden}
#perf-monitor.pm-top-right{top:12px;right:332px}
#perf-monitor.pm-top-left{top:12px;left:12px}
#perf-monitor.pm-bottom-right{bottom:12px;right:332px}
#perf-monitor.pm-bottom-left{bottom:12px;left:12px}
#perf-monitor .pm-title{display:flex;align-items:center;gap:6px;padding:6px 9px;cursor:pointer;
  color:#e0a458;text-transform:uppercase;letter-spacing:.08em;font-size:10px;border-bottom:1px solid rgba(255,255,255,.07)}
#perf-monitor .pm-title:hover{color:#f0c080}
#perf-monitor .pm-title::before{content:"▾";opacity:.6}
#perf-monitor.pm-collapsed .pm-title::before{content:"▸"}
#perf-monitor.pm-collapsed .pm-body{display:none}
#perf-monitor .pm-head{display:flex;align-items:baseline;gap:8px;padding:7px 9px 2px}
#perf-monitor .pm-fps{font-size:26px;font-weight:700;font-variant-numeric:tabular-nums;line-height:1}
#perf-monitor .pm-sub{color:${COLORS.dim};font-size:10px;font-variant-numeric:tabular-nums}
#perf-monitor .pm-spark{display:block;width:calc(100% - 18px);height:34px;margin:4px 9px 2px}
#perf-monitor .pm-body{padding-bottom:6px}
#perf-monitor .pm-group{padding:3px 9px 1px}
#perf-monitor .pm-group-title{color:${COLORS.dim};font-size:9px;text-transform:uppercase;letter-spacing:.1em;margin-top:3px}
#perf-monitor .pm-row{display:flex;justify-content:space-between;gap:8px;font-variant-numeric:tabular-nums}
#perf-monitor .pm-row .pm-k{color:${COLORS.dim}}
#perf-monitor .pm-row .pm-v{color:${COLORS.text}}
#perf-monitor .pm-bar{height:4px;border-radius:2px;background:#2c2c34;margin:2px 0 4px;overflow:hidden}
#perf-monitor .pm-bar>div{height:100%;width:0;border-radius:2px;background:${COLORS.ok};transition:width .25s,background .25s}
#perf-monitor .pm-alerts{display:flex;flex-wrap:wrap;gap:4px;padding:4px 9px 2px}
#perf-monitor .pm-alerts:empty{display:none}
#perf-monitor .pm-alert{padding:1px 6px;border-radius:8px;font-size:10px;border:1px solid currentColor}
#perf-monitor.pm-hidden{display:none}
`;

let cssInjected = false;
function injectCSS() {
  if (cssInjected || document.getElementById('pm-styles')) { cssInjected = true; return; }
  const s = document.createElement('style');
  s.id = 'pm-styles';
  s.textContent = CSS;
  document.head.append(s);
  cssInjected = true;
}

function fmtBytes(n) {
  if (!Number.isFinite(n)) return '—';
  const u = ['o', 'Ko', 'Mo', 'Go'];
  let i = 0, v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return (i === 0 ? v : v.toFixed(1)) + ' ' + u[i];
}

const fmtInt = (n) => (Number.isFinite(n) ? n.toLocaleString('fr-FR') : '—');

export class PerfMonitor {
  /**
   * @param {object} opts
   * @param {object} opts.renderer  PixelRenderer (a .renderer) ou WebGLRenderer three
   * @param {THREE.Scene} [opts.scene]
   * @param {object} [opts.options]  voir DEFAULTS
   */
  constructor({ renderer, scene = null, options = {} } = {}) {
    this.options = { ...DEFAULTS, ...options };
    this._gl = renderer?.renderer || renderer || null;
    this._scene = scene;
    this._running = false;
    this._disposed = false;
    this._raf = 0;
    this._timer = 0;
    this._prevAutoReset = true;

    // --- état de mesure ---
    this._lastFrameTs = 0;
    this._frameCount = 0;          // frames dans la seconde courante
    this._secStart = 0;
    this._fps = 0;
    this._frameMs = 0;            // moyenne glissante (EMA) du temps de frame
    this._fpsMin = Infinity;
    this._fpsMax = 0;
    this._history = [];           // 1 échantillon/s (fps), longueur = historySeconds
    this._lastHistSec = -1;
    this._lowFpsSince = 0;        // début de la période FPS < fpsWarn (0 = pas d'alerte)
    this._geoSamples = [];        // [t, geometries] pour la détection de fuite
    this._geoGrowing = false;
    this._alerts = [];

    // --- stats exposées (window.__perfStats) ---
    this.stats = {
      fps: 0, frameMs: 0, fpsMin: 0, fpsMax: 0,
      drawCalls: 0, triangles: 0, points: 0, lines: 0,
      geometries: 0, textures: 0, programs: 0,
      heapUsed: NaN, heapLimit: NaN, heapRatio: NaN,
      objects: 0, meshes: 0, instancedMeshes: 0, instances: 0, lights: 0,
      alerts: [],
    };

    this._buildDOM();
    this._onKey = (e) => {
      if (e.repeat || e.code !== 'KeyF') return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
      this.toggle();
    };
    window.addEventListener('keydown', this._onKey);
    window.__perfMonitor = this;
    window.__perfStats = this.stats;
    if (this.options.enabled) this.start();
  }

  // ---------------------------------------------------------------- DOM

  _buildDOM() {
    injectCSS();
    const root = document.createElement('div');
    root.id = 'perf-monitor';
    root.className = `pm-${this.options.position}` + (this.options.collapsed ? ' pm-collapsed' : '');
    root.title = 'Moniteur de performance — touche F pour masquer';

    const title = document.createElement('div');
    title.className = 'pm-title';
    title.textContent = 'Performance';
    title.addEventListener('click', () => this.setCollapsed(!root.classList.contains('pm-collapsed')));

    const body = document.createElement('div');
    body.className = 'pm-body';

    const head = document.createElement('div');
    head.className = 'pm-head';
    this._fpsEl = document.createElement('span');
    this._fpsEl.className = 'pm-fps';
    this._fpsEl.textContent = '—';
    this._subEl = document.createElement('span');
    this._subEl.className = 'pm-sub';
    head.append(this._fpsEl, this._subEl);

    this._spark = document.createElement('canvas');
    this._spark.className = 'pm-spark';
    this._spark.width = 260;
    this._spark.height = 34;

    this._alertsEl = document.createElement('div');
    this._alertsEl.className = 'pm-alerts';

    body.append(head, this._spark, this._alertsEl);

    // groupes de lignes
    this._rows = {};
    const group = (name, rows) => {
      const g = document.createElement('div');
      g.className = 'pm-group';
      const t = document.createElement('div');
      t.className = 'pm-group-title';
      t.textContent = name;
      g.append(t);
      for (const [key, label] of rows) {
        const r = document.createElement('div');
        r.className = 'pm-row';
        const k = document.createElement('span');
        k.className = 'pm-k';
        k.textContent = label;
        const v = document.createElement('span');
        v.className = 'pm-v';
        v.textContent = '—';
        r.append(k, v);
        this._rows[key] = v;
        g.append(r);
      }
      body.append(g);
      return g;
    };

    const gRendu = group('Rendu', [
      ['drawCalls', 'Draw calls'],
      ['triangles', 'Triangles'],
      ['points', 'Points'],
      ['lines', 'Lignes'],
    ]);
    const gMem = group('Mémoire GPU', [
      ['geometries', 'Géométries'],
      ['textures', 'Textures'],
      ['programs', 'Programmes'],
    ]);
    const gScene = group('Scène', [
      ['objects', 'Objets'],
      ['meshes', 'Meshes'],
      ['instances', 'Instances'],
      ['lights', 'Lumières'],
    ]);

    // barre heap (Chrome) — masquée si performance.memory indisponible
    const heapWrap = document.createElement('div');
    heapWrap.className = 'pm-group';
    heapWrap.dataset.heap = '1';
    const ht = document.createElement('div');
    ht.className = 'pm-group-title';
    ht.textContent = 'Heap JS';
    const heapRow = document.createElement('div');
    heapRow.className = 'pm-row';
    this._rows.heap = this._heapEl = document.createElement('span');
    this._heapEl.className = 'pm-v';
    this._heapEl.textContent = '—';
    heapRow.append(document.createTextNode('Utilisé / limite'), this._heapEl);
    const heapBar = document.createElement('div');
    heapBar.className = 'pm-bar';
    this._heapFill = document.createElement('div');
    heapBar.append(this._heapFill);
    heapWrap.append(ht, heapRow, heapBar);
    body.append(heapWrap);

    if (!performance.memory) heapWrap.style.display = 'none';

    root.append(title, body);
    document.body.append(root);
    this._root = root;
    this._gRendu = gRendu;
    this._gMem = gMem;
    this._gScene = gScene;
    this._gHeap = heapWrap;
  }

  // ---------------------------------------------------------------- API publique

  start() {
    if (this._disposed || this._running) return;
    this._running = true;
    this._root.classList.remove('pm-hidden');
    if (this._gl) { this._prevAutoReset = this._gl.info.autoReset; this._gl.info.autoReset = false; }
    this._lastFrameTs = performance.now();
    this._secStart = this._lastFrameTs;
    const loop = (ts) => {
      if (!this._running) return;
      this._raf = requestAnimationFrame(loop);
      this.frame(ts);
    };
    this._raf = requestAnimationFrame(loop);
    const period = Math.max(100, Math.round(1000 / this.options.updateHz));
    this._timer = setInterval(() => this._renderUI(), period);
    this._renderUI();
  }

  stop() {
    this._running = false;
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
    if (this._timer) clearInterval(this._timer);
    this._timer = 0;
    this._root.classList.add('pm-hidden');
    if (this._gl) this._gl.info.autoReset = this._prevAutoReset;
  }

  toggle() {
    if (this._running) this.stop(); else this.start();
  }

  setScene(scene) { this._scene = scene; }

  setVisible(visible) { this._root.classList.toggle('pm-hidden', !visible); }

  setCollapsed(collapsed) { this._root.classList.toggle('pm-collapsed', !!collapsed); }

  setOptions(opts = {}) {
    Object.assign(this.options, opts);
    if (opts.position) this._root.className = this._root.className.replace(/pm-(top|bottom)-(left|right)/, `pm-${opts.position}`);
    if (opts.collapsed !== undefined) this.setCollapsed(opts.collapsed);
    if (opts.enabled !== undefined) this.setVisible(!!opts.enabled);
  }

  dispose() {
    if (this._disposed) return;
    this.stop();
    this._disposed = true;
    window.removeEventListener('keydown', this._onKey);
    this._root.remove();
    if (window.__perfMonitor === this) delete window.__perfMonitor;
    if (window.__perfStats === this.stats) delete window.__perfStats;
  }

  // ---------------------------------------------------------------- mesure

  /** À appeler une fois par frame APRÈS renderer.render() (recommandé). Sinon, rAF interne suffit. */
  frame(ts = performance.now()) {
    if (this._disposed) return;
    const dt = ts - this._lastFrameTs;
    this._lastFrameTs = ts;
    if (dt > 0) {
      const ms = Math.min(dt, 1000); // borne : un onglet en arrière-plan ne doit pas polluer
      this._frameMs = this._frameMs ? this._frameMs * 0.9 + ms * 0.1 : ms;
    }
    this._frameCount++;

    // lecture des compteurs de la frame précédente + reset pour la suivante
    if (this._gl) {
      const info = this._gl.info;
      this.stats.drawCalls = info.render.calls;
      this.stats.triangles = info.render.triangles;
      this.stats.points = info.render.points;
      this.stats.lines = info.render.lines;
      info.reset();
    }

    // fenêtre de 1 s -> FPS courant
    const elapsed = ts - this._secStart;
    if (elapsed >= 1000) {
      this._fps = Math.round((this._frameCount * 1000) / elapsed);
      this.stats.fps = this._fps;
      this.stats.frameMs = this._frameMs;
      this._frameCount = 0;
      this._secStart = ts;
      this._pushHistory(this._fps);
      this._trackHealth(ts);
    }
  }

  _pushHistory(fps) {
    const max = this.options.historySeconds;
    this._history.push(fps);
    while (this._history.length > max) this._history.shift();
  }

  _trackHealth(ts) {
    const s = this.stats;
    const alerts = [];

    // FPS soutenu bas
    if (this._fps > 0 && this._fps < this.options.fpsWarn) {
      if (!this._lowFpsSince) this._lowFpsSince = ts;
      else if (ts - this._lowFpsSince > 3000) alerts.push({ level: 'warn', text: `FPS bas (${this._fps})` });
    } else {
      this._lowFpsSince = 0;
    }

    // heap
    const mem = performance.memory;
    if (mem) {
      s.heapUsed = mem.usedJSHeapSize;
      s.heapLimit = mem.jsHeapSizeLimit;
      s.heapRatio = mem.jsHeapSizeLimit ? mem.usedJSHeapSize / mem.jsHeapSizeLimit : NaN;
      if (s.heapRatio > this.options.heapWarnRatio) alerts.push({ level: 'warn', text: `Heap ${(s.heapRatio * 100).toFixed(0)} %` });
    } else {
      s.heapUsed = s.heapLimit = s.heapRatio = NaN;
    }

    // croissance continue des géométries (fuite probable)
    const win = this.options.geometryGrowthWindow * 1000;
    this._geoSamples.push([ts, this._gl ? this._gl.info.memory.geometries : 0]);
    while (this._geoSamples.length > 2 && ts - this._geoSamples[0][0] > win) this._geoSamples.shift();
    s.geometries = this._geoSamples[this._geoSamples.length - 1][1];
    const first = this._geoSamples[0][1];
    const last = this._geoSamples[this._geoSamples.length - 1][1];
    this._geoGrowing = ts - this._geoSamples[0][0] > win * 0.8 && last > first;
    if (this._geoGrowing) alerts.push({ level: 'warn', text: `Géométries +${last - first}` });

    // min/max récents : sur les 10 dernières secondes d'historique
    const recent = this._history.slice(-10);
    s.fpsMin = recent.length ? Math.min(...recent) : 0;
    s.fpsMax = recent.length ? Math.max(...recent) : 0;
    s.alerts = alerts;
    this._alerts = alerts;
  }

  // ---------------------------------------------------------------- affichage

  _renderUI() {
    if (this._disposed || this._root.classList.contains('pm-hidden')) return;
    const s = this.stats;
    const o = this.options;

    // FPS
    const fps = this._fps;
    this._fpsEl.textContent = fps ? String(fps) : '—';
    const color = !fps ? COLORS.dim : fps >= o.fpsWarn ? COLORS.ok : fps >= o.fpsBad ? COLORS.warn : COLORS.bad;
    this._fpsEl.style.color = color;
    this._subEl.textContent = fps
      ? `${this._frameMs.toFixed(1)} ms · min ${s.fpsMin} / max ${s.fpsMax}`
      : 'mesure…';

    this._setText('drawCalls', fmtInt(s.drawCalls), s.drawCalls > 1500 ? COLORS.warn : COLORS.text);
    this._setText('triangles', fmtInt(s.triangles));
    this._setText('points', fmtInt(s.points));
    this._setText('lines', fmtInt(s.lines));
    this._setText('geometries', fmtInt(this._gl ? this._gl.info.memory.geometries : 0), this._geoGrowing ? COLORS.warn : COLORS.text);
    this._setText('textures', fmtInt(this._gl ? this._gl.info.memory.textures : 0));
    this._setText('programs', fmtInt(this._gl ? this._gl.info.programs?.length ?? 0 : 0));
    this._sceneStats();
    this._setText('heap', Number.isFinite(s.heapUsed) ? `${fmtBytes(s.heapUsed)} / ${fmtBytes(s.heapLimit)}` : 'indisponible',
      s.heapRatio > o.heapWarnRatio ? COLORS.bad : COLORS.text);
    if (this._heapFill) {
      const r = Number.isFinite(s.heapRatio) ? Math.min(1, s.heapRatio) : 0;
      this._heapFill.style.width = (r * 100).toFixed(1) + '%';
      this._heapFill.style.background = r > o.heapWarnRatio ? COLORS.bad : r > o.heapWarnRatio * 0.65 ? COLORS.warn : COLORS.ok;
    }

    // alertes
    this._alertsEl.textContent = '';
    for (const a of this._alerts) {
      const b = document.createElement('span');
      b.className = 'pm-alert';
      b.style.color = a.level === 'bad' ? COLORS.bad : COLORS.warn;
      b.textContent = a.text;
      this._alertsEl.append(b);
    }

    this._drawSpark();
  }

  _setText(key, text, color) {
    const el = this._rows[key];
    if (!el) return;
    if (el.textContent !== text) el.textContent = text;
    el.style.color = color || COLORS.text;
  }

  _sceneStats() {
    const scene = this._scene;
    if (!scene) return;
    let objects = 0, meshes = 0, instanced = 0, instances = 0, lights = 0;
    scene.traverseVisible((o) => {
      objects++;
      if (o.isInstancedMesh) { instanced++; instances += o.count; }
      else if (o.isMesh) meshes++;
      else if (o.isLight) lights++;
    });
    this.stats.objects = objects;
    this.stats.meshes = meshes;
    this.stats.instancedMeshes = instanced;
    this.stats.instances = instances;
    this.stats.lights = lights;
    this._setText('objects', fmtInt(objects));
    this._setText('meshes', fmtInt(meshes));
    this._setText('instances', `${fmtInt(instances)} (${instanced} IM)`);
    this._setText('lights', fmtInt(lights));
  }

  _drawSpark() {
    const c = this._spark;
    if (!c || this._root.classList.contains('pm-collapsed')) return;
    const ctx = c.getContext('2d');
    const w = c.width, h = c.height;
    ctx.clearRect(0, 0, w, h);
    const max = Math.max(60, this.options.fpsWarn, ...this._history);
    const n = this._history.length;

    // seuil FPS
    const yThresh = h - (this.options.fpsWarn / max) * (h - 2) - 1;
    ctx.strokeStyle = 'rgba(224,164,88,.35)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(0, yThresh);
    ctx.lineTo(w, yThresh);
    ctx.stroke();
    ctx.setLineDash([]);

    if (n < 2) return;
    const step = w / Math.max(1, this.options.historySeconds - 1);
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const x = i * step;
      const y = h - 1 - (this._history[i] / max) * (h - 2);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = COLORS.ok;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.lineTo((n - 1) * step, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = 'rgba(125,211,125,.12)';
    ctx.fill();
  }
}