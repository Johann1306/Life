import * as THREE from 'three';
import { section, slider, colorInput, toggle, select, numberInput, button } from './widgets.js';
import {
  validateSpec, EYE_SHAPES, BROW_SHAPES, NOSE_SHAPES, MOUTH_SHAPES,
  EAR_SHAPES, BEARD_SHAPES, HAIR_STYLES, OUTFIT_TOPS, OUTFIT_LEGS, OUTFIT_ACCESSORIES
} from '../avatar/schema.js';
import { randomSpec } from '../avatar/random.js';
import { setWind, getWindState, setGustAuto } from '../scenery/wind.js';
import { SCENERY_SEED } from '../scenery/config.js';

// Styles injectés une seule fois dans <head>
function injectCSS() {
  if (document.getElementById('ac-panel-css')) return;
  const css = `
#control-panel{position:fixed;top:0;right:0;height:100vh;width:280px;overflow-y:auto;
  box-sizing:border-box;padding:12px 14px 40px;background:rgba(14,14,18,.82);color:#d8d8e0;
  font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;z-index:9999;
  backdrop-filter:blur(6px);border-left:1px solid rgba(255,255,255,.08);
  transform:translateX(0);transition:transform .28s ease}
#control-panel.collapsed{transform:translateX(100%)}
#ac-collapse{position:fixed;top:8px;right:292px;width:30px;height:30px;z-index:10000;
  background:rgba(14,14,18,.82);color:#d8d8e0;border:1px solid rgba(255,255,255,.12);
  border-radius:4px;cursor:pointer;font-size:16px;transition:right .28s ease}
#control-panel.collapsed ~ #ac-collapse{right:8px}
#control-panel h3{margin:14px 0 6px;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#8ab4f8}
`;
  const el = document.createElement('style');
  el.id = 'ac-panel-css';
  el.textContent = css;
  document.head.appendChild(el);
}

import { FOG_NEAR, FOG_FAR } from '../scenery/config.js';

// Applique fn à chaque matériau standard/physique unique de la scène.
// T07 : les matériaux marqués `userData.locked === true` (ciel, soleil, nuages, montagnes —
// T05/T06) sont ignorés : ils ont un look volontaire (ShaderMaterial/Lambert/fog:false) que
// les sliders globaux Matériaux (roughness/metalness/émission) ne doivent pas altérer.
function forEachMaterial(scene, fn) {
  const seen = new Set();
  scene.traverse((o) => {
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      if (seen.has(m)) continue;
      seen.add(m);
      if (m.userData?.locked === true) continue;
      if (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) fn(m);
    }
  });
}

export class ControlPanel {
  constructor({ renderer, scene, camera, controls, lights, onCrowdCount, spec, onAvatarChange, onSunDirection, scenery = null }) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.controls = controls;
    this.lights = lights;
    this._onCrowdCount = onCrowdCount;
    // P5-Scenery T05 : callback appelé quand les sliders Azimuth/Élévation clé bougent
    // (reçoit la direction normalisée du soleil) pour synchroniser le soleil visible.
    this._onSunDirection = onSunDirection || null;
    // P5-Scenery T07 : { forest, groundcover, sky, mountains, wind } — null => section "Décor" vide.
    this._scenery = scenery;
    this.state = { autoRotate: false, autoRotateSpeed: 0.004 };

    // P4 : spec de l'avatar éditable en direct (tous les champs).
    this.avatarSpec = validateSpec(spec);
    this._onAvatarChange = onAvatarChange;
    this._avatarRefreshers = [];

    injectCSS();

    const panel = document.createElement('div');
    panel.id = 'control-panel';
    const btn = document.createElement('button');
    btn.id = 'ac-collapse';
    btn.textContent = '≡';
    btn.title = 'Replier / déplier';
    btn.addEventListener('click', () => panel.classList.toggle('collapsed'));

    panel.append(
      this.#avatarSection(),
      this.#renderSection(),
      this.#lightSection(),
      this.#materialSection(),
      this.#envSection(),
      this.#cameraSection(),
      this.#scenerySection()
    );
    document.body.append(panel, btn);
  }

  // --- P4 : section "Avatar" — tous les champs de la spec AvatarSpec ------------

  #avatarSection() {
    const s = section('Avatar', { collapsible: true });
    const b = s.body;
    // Chaque widget expose setValue ; on collecte (widget, getter) pour refreshAvatar().
    const R = this._avatarRefreshers;
    const keep = (w, get) => { R.push(() => w.setValue(get())); return w; };
    const spec = () => this.avatarSpec;
    const apply = () => this.#applyAvatar();
    // Tout champ de l'Avatar déclenche la reconstruction (slider, couleur, select).
    const set = (fn) => (v) => { fn(v); apply(); };
    const opts = (arr) => arr.map((v) => ({ label: v, value: v }));

    // Corps : sliders numériques (hauteur, carrure, proportions).
    const bodySliders = [
      ['Hauteur', () => spec().body.height, (v) => { spec().body.height = v; }, 0.5, 2],
      ['Carrure', () => spec().body.build, (v) => { spec().body.build = v; }, 0.5, 2],
      ['Tête (prop.)', () => spec().body.proportions.head, (v) => { spec().body.proportions.head = v; }, 0.5, 2],
      ['Torse (prop.)', () => spec().body.proportions.torso, (v) => { spec().body.proportions.torso = v; }, 0.5, 2],
      ['Jambes (prop.)', () => spec().body.proportions.legs, (v) => { spec().body.proportions.legs = v; }, 0.5, 2],
      ['Bras (prop.)', () => spec().body.proportions.arms, (v) => { spec().body.proportions.arms = v; }, 0.5, 2]
    ];
    for (const [label, get, setFn, min, max] of bodySliders) {
      // Bugfix : le setter doit aussi déclencher la reconstruction (apply).
      b.append(keep(slider(label, min, max, 0.01, get(), set(setFn)), get));
    }

    // Couleurs
    const colors = [
      ['Peau', () => spec().body.colors.skin, (v) => { spec().body.colors.skin = v; }],
      ['Cheveux', () => spec().body.colors.hair, (v) => { spec().body.colors.hair = v; spec().hair.color = v; }],
      ['Yeux', () => spec().body.colors.eyes, (v) => { spec().body.colors.eyes = v; }],
      ['Tenue (principal)', () => spec().body.colors.outfitPrimary, (v) => { spec().body.colors.outfitPrimary = v; }],
      ['Tenue (secondaire)', () => spec().body.colors.outfitSecondary, (v) => { spec().body.colors.outfitSecondary = v; }]
    ];
    for (const [label, get, setFn] of colors) b.append(keep(colorInput(label, get(), set(setFn)), get));

    // Visage : selects de formes + sliders yeux/sourcils.
    const faceSelects = [
      ['Yeux (forme)', () => spec().face.eyes.shape, (v) => { spec().face.eyes.shape = v; }, opts(EYE_SHAPES)],
      ['Sourcils (forme)', () => spec().face.eyebrows.shape, (v) => { spec().face.eyebrows.shape = v; }, opts(BROW_SHAPES)],
      ['Nez (forme)', () => spec().face.nose.shape, (v) => { spec().face.nose.shape = v; }, opts(NOSE_SHAPES)],
      ['Bouche (forme)', () => spec().face.mouth.shape, (v) => { spec().face.mouth.shape = v; }, opts(MOUTH_SHAPES)],
      ['Oreilles (forme)', () => spec().face.ears.shape, (v) => { spec().face.ears.shape = v; }, opts(EAR_SHAPES)],
      ['Barbe (forme)', () => spec().face.beard.shape, (v) => { spec().face.beard.shape = v; }, opts(BEARD_SHAPES)],
      ['Cheveux (style)', () => spec().hair.style, (v) => { spec().hair.style = v; }, opts(HAIR_STYLES)],
      ['Haut (tenue)', () => spec().outfit.top, (v) => { spec().outfit.top = v; }, opts(OUTFIT_TOPS)],
      ['Jambes (tenue)', () => spec().outfit.legs, (v) => { spec().outfit.legs = v; }, opts(OUTFIT_LEGS)],
      ['Accessoire', () => spec().outfit.accessory, (v) => { spec().outfit.accessory = v; }, opts(OUTFIT_ACCESSORIES)]
    ];
    for (const [label, get, setFn, options] of faceSelects) b.append(keep(select(label, options, set(setFn)), get));

    const faceSliders = [
      ['Yeux (taille)', () => spec().face.eyes.size, (v) => { spec().face.eyes.size = v; }, 0.3, 3],
      ['Yeux (écart)', () => spec().face.eyes.spacing, (v) => { spec().face.eyes.spacing = v; }, 0.3, 3],
      ['Sourcils (angle)', () => spec().face.eyebrows.angle, (v) => { spec().face.eyebrows.angle = v; }, -1, 1]
    ];
    for (const [label, get, setFn, min, max] of faceSliders) {
      // Bugfix : le setter doit aussi déclencher la reconstruction (apply).
      b.append(keep(slider(label, min, max, 0.01, get(), set(setFn)), get));
    }

    // Animations
    b.append(keep(toggle('Anim : marche', spec().animations.walk, (v) => { spec().animations.walk = v; apply(); }), () => spec().animations.walk));
    b.append(keep(toggle('Anim : idle', spec().animations.idle, (v) => { spec().animations.idle = v; apply(); }), () => spec().animations.idle));
    b.append(keep(toggle('Anim : visage', spec().animations.face, (v) => { spec().animations.face = v; apply(); }), () => spec().animations.face));

    // Seed visible + éditable + bouton aléatoire.
    b.append(keep(numberInput('Seed', spec().seed, (v) => {
      this.setAvatarSpec(randomSpec(Math.abs(Math.floor(v)) >>> 0));
    }, { min: 0, step: 1 }), () => spec().seed));
    b.append(button('🎲 Aléatoire', () => {
      this.setAvatarSpec(randomSpec((Math.random() * 0xffffffff) >>> 0));
    }));

    return s;
  }

  // Reconstruit l'avatar (débounce court : les sliders envoient beaucoup d'évnements).
  #applyAvatar() {
    if (!this._onAvatarChange) return;
    clearTimeout(this._avatarTimer);
    this._avatarTimer = setTimeout(() => this._onAvatarChange(this.avatarSpec), 60);
  }

  // Remplace la spec courante et resynchronise tous les widgets de la section Avatar.
  setAvatarSpec(spec) {
    this.avatarSpec = validateSpec(spec);
    for (const setValue of this._avatarRefreshers) setValue();
    this.#applyAvatar();
  }

  // Synchronise l'UI depuis une spec externe (ex. changement via console).
  refreshAvatar() {
    for (const setValue of this._avatarRefreshers) setValue();
  }

  #renderSection() {
    const u = this.renderer.uniforms;
    const s = section('Rendu');
    s.append(
      slider('Pixel', 1, 16, 1, 1, (v) => this.renderer.setPixelSize(v)),
      slider('Dither', 0, 1, 0.01, 0, (v) => { u.uDither.value = v; }),
      select('Quantization', [{ label: 'off', value: 0 }, { label: '8', value: 8 }, { label: '16', value: 16 }, { label: '32', value: 32 }, { label: '64', value: 64 }], (v) => {
        u.uQuantize.value = v > 0;
        u.uLevels.value = v || 32;
      }),
      slider('Contours Sobel', 0, 2, 0.01, 0, (v) => { u.uEdgeStrength.value = v; }),
      slider('Exposition', 0.2, 3, 0.01, 1, (v) => { u.uExposure.value = v; }),
      // P100 : moniteur de performance (touche F = équivalent)
      toggle('Moniteur de perf (F)', !!window.__perfMonitor?._running, (v) => {
        const pm = window.__perfMonitor;
        if (pm && pm._running !== v) pm.toggle();
      })
    );
    return s;
  }

  #lightSection() {
    const { key, hemi, rim } = this.lights;
    const s = section('Lumière');
    // Position sphérique (rayon 12) de la lumière clé
    const placeKey = () => {
      const az = (+key.userData._az || 45);
      const el = (+key.userData._el || 50);
      // T05 : délègue à lights.setSunDirection (même formule sphérique, r=12) qui renvoie
      // la direction normalisée ; on la transmet au callback (soleil visible du dôme).
      const dir = this.lights.setSunDirection ? this.lights.setSunDirection(az, el) : null;
      if (dir && this._onSunDirection) this._onSunDirection(dir);
    };
    key.userData = { _az: 45, _el: 50 };
    placeKey(); // comportement pré-T05 conservé : positionne la clé sur les valeurs par défaut des sliders
    s.append(
      slider('Azimuth clé', 0, 360, 1, 45, (v) => { key.userData._az = v; placeKey(); }),
      slider('Élévation clé', 0, 90, 1, 50, (v) => { key.userData._el = v; placeKey(); }),
      slider('Intensité clé', 0, 5, 0.01, key.intensity, (v) => { key.intensity = v; }),
      slider('Intensité hémisph.', 0, 3, 0.01, hemi.intensity, (v) => { hemi.intensity = v; }),
      slider('Intensité rim', 0, 3, 0.01, rim.intensity, (v) => { rim.intensity = v; }),
      colorInput('Couleur rim', '#' + rim.color.getHexString(), (v) => { rim.color.set(v); }),
      toggle('Ombres', true, (v) => { key.castShadow = v; this.renderer.renderer.shadowMap.needsUpdate = true; })
    );
    return s;
  }

  #materialSection() {
    const s = section('Matériaux');
    let rough = 0.5, metal = 0;
    forEachMaterial(this.scene, (m) => { if (rough === 0.5 && metal === 0) { rough = m.roughness; metal = m.metalness; } });
    s.append(
      slider('Roughness', 0, 1, 0.01, rough, (v) => forEachMaterial(this.scene, (m) => { m.roughness = v; })),
      slider('Metalness', 0, 1, 0.01, metal, (v) => forEachMaterial(this.scene, (m) => { m.metalness = v; })),
      slider('Émission', 0, 1, 0.01, 0, (v) => forEachMaterial(this.scene, (m) => { m.emissive.copy(m.color).multiplyScalar(v); }))
    );
    return s;
  }

  #envSection() {
    const s = section('Environnement');
    const uniforms = {
      uTop: { value: new THREE.Color('#7fa8d9') },
      uBottom: { value: new THREE.Color('#3a3226') }
    };
    const envScene = new THREE.Scene();
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms,
      vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 uTop; uniform vec3 uBottom; varying vec3 vP;
        void main(){ float t = clamp(normalize(vP).y * 0.5 + 0.5, 0.0, 1.0); gl_FragColor = vec4(mix(uBottom, uTop, t), 1.0); }`
    });
    const skyGeo = new THREE.SphereGeometry(50, 32, 16);
    envScene.add(new THREE.Mesh(skyGeo, skyMat));
    const pmrem = new THREE.PMREMGenerator(this.renderer.renderer);
    const envTex = pmrem.fromScene(envScene, 0.04).texture;
    this.scene.environment = envTex;
    pmrem.dispose();
    skyGeo.dispose();
    skyMat.dispose();

    const bg = this.scene.background instanceof THREE.Color ? this.scene.background : new THREE.Color('#3a3226');
    s.append(
      slider('Intensité env', 0, 3, 0.01, 1, (v) => { this.scene.environmentIntensity = v; }),
      slider('Foule', 0, 100, 1, 20, (v) => this.#onCrowdCount(v)),
      colorInput('Couleur fond', '#' + bg.getHexString(), (v) => {
        if (!this.scene.background || !this.scene.background.isColor) this.scene.background = new THREE.Color(v);
        else this.scene.background.set(v);
        if (this.scene.fog) this.scene.fog.color.set(v);
      }),
      select('Fond', [{ label: 'uni', value: 'solid' }, { label: 'dégradé (fog)', value: 'fog' }], (v) => {
        this.scene.fog = v === 'fog' ? new THREE.Fog(this.scene.background?.getHex?.() ?? 0x3a3226, FOG_NEAR, FOG_FAR) : null;
      })
    );
    // Sélection initiale cohérente avec l'état de la scène
    const initSel = s.querySelector('select');
    if (initSel) initSel.value = this.scene.fog ? 'fog' : 'solid';
    return s;
  }

  // Régénération de la foule différée (évite de reconstruire à chaque pas du slider).
  #onCrowdCount(n) {
    if (!this._onCrowdCount) return;
    clearTimeout(this._crowdTimer);
    this._crowdTimer = setTimeout(() => this._onCrowdCount(n), 150);
  }

  // --- P5-Scenery T07 : section "Décor" (vent, densités, seed, ciel) --------------------

  #scenerySection() {
    const s = section('Décor', { collapsible: true });
    const sc = this._scenery;
    if (!sc) {
      const note = document.createElement('div');
      note.textContent = 'Décor non chargé (option scenery absente)';
      s.body.append(note);
      return s;
    }
    const b = s.body;
    const wind = sc.wind || { setWind, getWindState };

    // Vent : uniforms partagés (wind.js) — effet immédiat, pas de régénération.
    b.append(slider('Vent : intensité', 0, 1, 0.01, wind.getWindState().strength, (v) => wind.setWind({ strength: v })));
    b.append(slider('Vent : direction', 0, 360, 1, wind.getWindState().directionDeg, (v) => wind.setWind({ directionDeg: v })));
    // Rafales : le slider fige uWindGust (mode manuel) ; le toggle rend la rafale naturelle.
    b.append(slider('Vent : rafales', 0, 1, 0.01, getWindState().gust, (v) => { setGustAuto(false); wind.setWind({ gust: v }); }));
    b.append(toggle('Rafales naturelles', true, (v) => {
      setGustAuto(v);
      if (!v) wind.setWind({ gust: getWindState().gust });
    }));

    // Densités : régénération lourde => debounce 150 ms (même pattern que #onCrowdCount).
    b.append(slider('Densité : arbres', 0, 1, 0.05, 1, (v) => this.#debounced('forest', v)));
    b.append(slider('Densité : herbe/fleurs', 0, 1, 0.05, 1, (v) => this.#debounced('groundcover', v)));
    // Nuages : simple InstancedMesh.count (sky.setCloudDensity) => immédiat, pas de debounce.
    b.append(slider('Densité : nuages', 0, 1, 0.05, 1, (v) => sc.sky?.setCloudDensity(v)));

    // Seed : régénère forêt + couverture + montagnes + nuages (T08 : sky.setSeed, avant figé).
    const seedInput = numberInput('Seed décor', sc.forest?.seed ?? SCENERY_SEED, (v) => this.#regenerateAll(v), { min: 0, step: 1 });
    b.append(seedInput);
    b.append(button('🎲 Décor aléatoire', () => {
      const seed = (Math.random() * 0xffffffff) >>> 0;
      seedInput.setValue(seed);
      this.#regenerateAll(seed);
    }));

    // Visibilité + teinte horizon.
    b.append(toggle('Montagnes', true, (v) => { if (sc.mountains) sc.mountains.group.visible = v; }));
    b.append(toggle('Ciel', true, (v) => { if (sc.sky) sc.sky.group.visible = v; }));
    b.append(colorInput('Teinte horizon', sc.sky?.colors?.horizon ?? '#f2b27a', (v) => sc.sky?.setColors({ horizon: v })));
    return s;
  }

  // Régénération différée (150 ms) d'un système scenery : 'forest' | 'groundcover'.
  #debounced(kind, density) {
    const timers = (this._sceneryTimers ||= {});
    clearTimeout(timers[kind]);
    timers[kind] = setTimeout(() => {
      const sys = this._scenery?.[kind];
      if (sys) sys.regenerate(density);
    }, 150);
  }

  // Seed global du décor : forêt, couverture végétale, montagnes (débounce 150 ms).
  #regenerateAll(seed) {
    const timers = (this._sceneryTimers ||= {});
    clearTimeout(timers.seed);
    timers.seed = setTimeout(() => {
      const sc = this._scenery;
      if (!sc) return;
      const s = Math.abs(Math.floor(seed)) >>> 0;
      if (sc.forest) { sc.forest.seed = s; sc.forest.regenerate(sc.forest.density); }
      if (sc.groundcover) { sc.groundcover.seed = s; sc.groundcover.regenerate(sc.groundcover.density); }
      if (sc.mountains) sc.mountains.regenerate(s);
      if (sc.sky?.setSeed) sc.sky.setSeed(s); // T08 : replace les nuages (déterministe)
    }, 150);
  }

  #cameraSection() {
    const s = section('Caméra');
    const c = this.controls;
    s.append(
      slider('FOV', 20, 100, 1, this.camera.fov, (v) => { this.camera.fov = v; this.camera.updateProjectionMatrix(); }),
      slider('Distance min', 0.5, 10, 0.1, c.minDistance, (v) => { c.minDistance = v; if (c.radius < v) c.radius = v; }),
      slider('Distance max', 5, 50, 0.5, c.maxDistance, (v) => { c.maxDistance = v; if (c.radius > v) c.radius = v; }),
      slider('Vitesse orbite', 0.001, 0.02, 0.001, c.rotateSpeed, (v) => { c.rotateSpeed = v; }),
      toggle('Auto-rotation', false, (v) => { this.state.autoRotate = v; })
    );
    return s;
  }
}