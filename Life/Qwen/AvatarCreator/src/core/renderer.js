import * as THREE from 'three';

const VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FRAG = /* glsl */`
uniform sampler2D uScene;
uniform vec2 uResolution;   // taille de la cible basse résolution en pixels
uniform float uLevels;
uniform bool uQuantize;
uniform float uEdgeStrength;
uniform float uDither;      // intensité du dithering
uniform float uExposure;     // exposition globale
varying vec2 vUv;

float bayer4x4(vec2 p) {
  vec2 c = floor(mod(p, 4.0));
  const float M[16] = float[16](
    0.0, 8.0, 2.0, 10.0,
    12.0, 4.0, 14.0, 6.0,
    3.0, 11.0, 1.0, 9.0,
    15.0, 7.0, 13.0, 5.0
  );
  int i = int(c.y) * 4 + int(c.x);
  for (int k = 0; k < 16; k++) {
    if (k == i) return M[k] / 16.0;
  }
  return 0.0;
}

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

vec3 sampleScene(vec2 uv) {
  vec2 texel = floor(uv * uResolution) / uResolution;
  return texture2D(uScene, texel).rgb;
}

vec3 toSRGB(vec3 c) { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }

void main() {
  vec2 uv = vUv;
  vec3 color = sampleScene(uv);

  // exposition appliquée avant le dithering / la quantization
  color *= uExposure;

  // dithering ordonné pondéré par uDither
  float d = (bayer4x4(gl_FragCoord.xy) - 0.5) / max(uLevels, 1.0);
  color += d * uDither;

  if (uQuantize) {
    color = floor(max(color, 0.0) * uLevels + 0.5) / uLevels;
  }

  // contours sobel sur la luminance
  vec2 t = 1.0 / uResolution;
  float tl = luma(sampleScene(uv + vec2(-t.x,  t.y)));
  float tc = luma(sampleScene(uv + vec2( 0.0,  t.y)));
  float tr = luma(sampleScene(uv + vec2( t.x,  t.y)));
  float ml = luma(sampleScene(uv + vec2(-t.x,  0.0)));
  float mr = luma(sampleScene(uv + vec2( t.x,  0.0)));
  float bl = luma(sampleScene(uv + vec2(-t.x, -t.y)));
  float bc = luma(sampleScene(uv + vec2( 0.0, -t.y)));
  float br = luma(sampleScene(uv + vec2( t.x, -t.y)));
  float gx = tl + 2.0 * ml + bl - tr - 2.0 * mr - br;
  float gy = tl + 2.0 * tc + tr - bl - 2.0 * bc - br;
  float edge = clamp(sqrt(gx * gx + gy * gy), 0.0, 1.0);
  color *= 1.0 - edge * uEdgeStrength;

  gl_FragColor = vec4(toSRGB(color), 1.0);
}`;

export class PixelRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    // Rendu net par défaut : pixelRatio adapté à l'écran (plafonné à 2 pour rester fluide).
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.pixelSize = 1; // 1 = pleine résolution (look net) par défaut
    this.width = canvas.clientWidth || canvas.width || 1;
    this.height = canvas.clientHeight || canvas.height || 1;

    this.target = new THREE.WebGLRenderTarget(1, 1, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RGBAFormat,
      colorSpace: THREE.NoColorSpace,
      depthBuffer: true,
      stencilBuffer: false,
      // MSAA sur la cible de rendu : contours lissés même en post-process.
      samples: 4,
    });

    this.uniforms = {
      uScene: { value: this.target.texture },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uLevels: { value: 32 },
      uQuantize: { value: false }, // par défaut : pas de quantization (aligné sur le select "off")
      uEdgeStrength: { value: 0 },
      uDither: { value: 0 },
      uExposure: { value: 1.0 },
    };

    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: false,
      depthTest: false,
      depthWrite: false,
    });

    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.postScene = new THREE.Scene();
    this.postScene.add(this.quad);
    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.setSize(this.width, this.height);
  }

  // taille de la cible basse résolution dérivée du pixel size
  setPixelSize(n) {
    this.pixelSize = Math.max(1, Math.floor(n) || 1);
    this.setSize(this.width, this.height);
  }

  setSize(w, h) {
    this.width = Math.max(1, w | 0);
    this.height = Math.max(1, h | 0);
    this.renderer.setSize(this.width, this.height, false);
    const rw = Math.ceil(this.width / this.pixelSize);
    const rh = Math.ceil(this.height / this.pixelSize);
    this.target.setSize(rw, rh);
    this.uniforms.uResolution.value.set(rw, rh);
  }

  // intensité du dithering
  setDither(v) { this.uniforms.uDither.value = v; }

  // exposition globale
  setExposure(v) { this.uniforms.uExposure.value = v; }

  // force des contours
  setEdgeStrength(v) { this.uniforms.uEdgeStrength.value = v; }

  // niveaux de quantization (0 = désactivé)
  setQuantization(levels) {
    this.uniforms.uLevels.value = levels;
    this.uniforms.uQuantize.value = levels > 0;
  }

  render(scene, camera) {
    this.renderer.setRenderTarget(this.target);
    this.renderer.clear();
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCamera);
  }

  dispose() {
    this.target.dispose();
    this.material.dispose();
    this.quad.geometry.dispose();
    this.postScene.remove(this.quad);
    this.renderer.dispose();
  }
}