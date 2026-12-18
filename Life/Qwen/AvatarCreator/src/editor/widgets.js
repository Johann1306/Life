// Fabriques de widgets DOM, sans dépendance.
const CSS = `
#ac-widgets{display:none}
.panel-section{background:#16161ecc;color:#cfd2dc;font:12px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;padding:8px 10px;margin:6px 0;border-radius:6px;border:1px solid #ffffff14}
.panel-section-title{color:#e0a458;text-transform:uppercase;letter-spacing:.08em;font-size:11px;margin-bottom:6px;border-bottom:1px solid #ffffff12;padding-bottom:4px}
.widget-row{display:flex;flex-direction:column;gap:2px;margin:6px 0}
.widget-row label{color:#cfd2dc;opacity:.85}
.widget-row input[type=range]{-webkit-appearance:none;appearance:none;width:100%;height:14px;background:transparent;cursor:pointer}
.widget-row input[type=range]::-webkit-slider-runnable-track{height:4px;border-radius:2px;background:#2c2c34}
.widget-row input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:12px;height:12px;margin-top:-4px;border-radius:50%;background:#e0a458;border:none}
.widget-row input[type=range]::-moz-range-track{height:4px;border-radius:2px;background:#2c2c34}
.widget-row input[type=range]::-moz-range-thumb{width:12px;height:12px;border:none;border-radius:50%;background:#e0a458}
.widget-value{color:#e0a458;align-self:flex-end;font-variant-numeric:tabular-nums}
.widget-row input[type=color]{width:100%;height:22px;padding:0;border:1px solid #ffffff20;background:transparent;border-radius:4px;cursor:pointer}
.widget-row select{width:100%;background:#1e1e26;color:#cfd2dc;border:1px solid #ffffff20;border-radius:4px;padding:3px;font:inherit}
.widget-row.ac-toggle{flex-direction:row;align-items:center;justify-content:space-between;gap:8px}
.ac-switch{position:relative;width:34px;height:18px;flex:0 0 auto}
.ac-switch input{position:absolute;inset:0;opacity:0;margin:0;cursor:pointer}
.ac-switch span{position:absolute;inset:0;background:#2c2c34;border-radius:9px;transition:background .15s;pointer-events:none}
.ac-switch span::after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#cfd2dc;transition:transform .15s}
.ac-switch input:checked+span{background:#e0a458}
.ac-switch input:checked+span::after{transform:translateX(16px);background:#16161e}
.panel-section-title.collapsible{cursor:pointer;user-select:none}
.panel-section-title.collapsible:hover{color:#f0c080}
.panel-section-title.collapsible::before{content:"▾ ";opacity:.6}
.panel-section-title.collapsed::before{content:"▸ "}
.ac-hidden{display:none}
.widget-row input[type=number]{width:100%;box-sizing:border-box;background:#1e1e26;color:#cfd2dc;border:1px solid #ffffff20;border-radius:4px;padding:3px;font:inherit}
.ac-btn{width:100%;margin:6px 0;padding:6px;background:#2c2c34;color:#e0a458;border:1px solid #ffffff20;border-radius:4px;cursor:pointer;font:inherit}
.ac-btn:hover{background:#3a3a44}
`;

let injected = false;
function injectCSS() {
  if (injected || document.getElementById("ac-widgets")) { injected = true; return; }
  const s = document.createElement("style");
  s.id = "ac-widgets";
  s.textContent = CSS;
  document.head.append(s);
  injected = true;
}

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  for (const k of kids) n.append(k);
  return n;
};

export function section(title, { collapsible = false } = {}) {
  injectCSS();
  const body = el("div", { className: "panel-section-body" });
  const titleEl = el("div", { className: "panel-section-title", textContent: title });
  if (collapsible) {
    titleEl.classList.add("collapsible");
    titleEl.title = "Replier / déplier";
    titleEl.addEventListener("click", () => {
      body.classList.toggle("ac-hidden");
      titleEl.classList.toggle("collapsed");
    });
  }
  const sec = el("div", { className: "panel-section" }, titleEl, body);
  sec.body = body; // accès direct au contenu
  return sec;
}

export function slider(label, min, max, step, value, onInput) {
  injectCSS();
  // formatage selon le pas : entier, 2 ou 3 décimales
  const dec = step >= 1 ? 0 : step >= 0.01 ? 2 : 3;
  const fmt = v => Number(v).toFixed(dec);
  const out = el("span", { className: "widget-value", textContent: fmt(value) });
  const range = el("input", { type: "range", min, max, step, value });
  range.addEventListener("input", () => {
    const v = parseFloat(range.value);
    out.textContent = fmt(v);
    onInput?.(v);
  });
  const row = el("div", { className: "widget-row" }, el("label", { textContent: label }), range, out);
  row.setValue = (v) => { range.value = v; out.textContent = fmt(v); };
  return row;
}

export function numberInput(label, value, onChange, { min, max, step = 1 } = {}) {
  injectCSS();
  const input = el("input", { type: "number", value, step });
  if (min !== undefined) input.min = min;
  if (max !== undefined) input.max = max;
  input.addEventListener("change", () => {
    const v = parseFloat(input.value);
    if (!Number.isFinite(v)) { input.value = value; return; }
    onChange?.(v);
  });
  const row = el("div", { className: "widget-row" }, el("label", { textContent: label }), input);
  row.setValue = (v) => { input.value = v; };
  return row;
}

export function button(label, onClick) {
  injectCSS();
  const btn = el("button", { className: "ac-btn", textContent: label });
  btn.addEventListener("click", () => onClick?.());
  return btn;
}

export function colorInput(label, value, onChange) {
  injectCSS();
  const input = el("input", { type: "color", value });
  input.addEventListener("input", () => onChange?.(input.value));
  const row = el("div", { className: "widget-row" }, el("label", { textContent: label }), input);
  row.setValue = (v) => { input.value = v; };
  return row;
}

export function toggle(label, checked, onChange) {
  injectCSS();
  const box = el("input", { type: "checkbox", checked: !!checked });
  box.addEventListener("change", () => onChange?.(box.checked));
  const sw = el("label", { className: "ac-switch" }, box, el("span"));
  const row = el("div", { className: "widget-row ac-toggle" }, el("label", { textContent: label }), sw);
  row.setValue = (v) => { box.checked = !!v; };
  return row;
}

export function select(label, options, onChange) {
  injectCSS();
  const sel = el("select");
  for (const o of options) {
    const { label: text, value } = typeof o === "string" ? { label: o, value: o } : o;
    sel.append(el("option", { value, textContent: text }));
  }
  sel.addEventListener("change", () => onChange?.(sel.value));
  const row = el("div", { className: "widget-row" }, el("label", { textContent: label }), sel);
  row.setValue = (v) => { sel.value = v; };
  return row;
}
