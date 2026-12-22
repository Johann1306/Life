/**
 * Backend Web Audio de l'AudioManager (T-019).
 * - Contexte `AudioContext` créé paresseusement (premier createBuffer/resume), jamais au niveau module ;
 * - SFX et BGM synthétisés en PCM mono (aucun fichier externe, zéro dépendance) ;
 * - enveloppe exponentielle sur chaque son : pas de clic de bord ;
 * - chaque voix = BufferSource → GainNode → destination ; `stop(fade)` est idempotent.
 */
import { AUDIO } from '../config/GameConfig';
import type { AudioBackend, AudioBufferHandle, AudioVoiceHandle, SfxName, BgmName } from './AudioManager';

type AudioContextCtor = new () => AudioContext;
type WindowWithWebkit = { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };

/**
 * Indique si Web Audio est disponible dans l'environnement courant (navigateur).
 * @returns `true` si `window.AudioContext` (ou `webkitAudioContext`) existe.
 */
export function isWebAudioAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as WindowWithWebkit;
  return w.AudioContext !== undefined || w.webkitAudioContext !== undefined;
}

/** Crée un contexte AudioContext (standard puis préfixé webkit). */
function createContext(): AudioContext {
  const w = typeof window !== 'undefined' ? (window as unknown as WindowWithWebkit) : {};
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (Ctor === undefined) throw new Error('Web Audio indisponible');
  return new Ctor();
}

/** Bruit pseudo-aléatoire déterministe (LCG) : même rendu à chaque génération. */
function makeNoise(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s / 0xffffffff) * 2 - 1;
  };
}

/** Enveloppe : attaque linéaire courte puis décroissance exponentielle (pas de clic de bord). */
function envelope(t: number, duration: number, decay: number, attack = 0.002): number {
  if (t < 0 || t >= duration) return 0;
  const a = attack > 0 ? Math.min(1, t / attack) : 1;
  const rel = t >= duration - attack ? Math.max(0, (duration - t) / attack) : 1;
  return a * rel * Math.exp(-decay * t);
}

/** Phase d'un sinus de fréquence `f0` Hz variant linéairement vers `f1` Hz sur `duration`. */
function sweepPhase(t: number, f0: number, f1: number, duration: number): number {
  const k = Math.min(1, Math.max(0, t / duration));
  const f = f0 + (f1 - f0) * k;
  return 2 * Math.PI * f * t;
}

/** Générateurs de bruit déterministes fournis au rendu d'un SFX. */
type NoiseSet = { readonly light: () => number; readonly heavy: () => number; readonly dash: () => number };

/** Spécification de synthèse d'un SFX : durée (s) et générateur d'échantillons. */
type SfxSpec = { readonly duration: number; readonly render: (t: number, noise: NoiseSet) => number };

/**
 * Table privée des SFX : 14 entrées, une par nom de `SFX_NAMES`.
 * Impacts (T-026) : attaque quasi nulle (0.0005 s), décroissance plus sèche
 * (decay relevé) et pitch-down rapide (balayage borné sur une fenêtre courte)
 * pour un rendu plus "punchy" sans latence ajoutée.
 */
const SFX_SPECS: Record<SfxName, SfxSpec> = {
  punch_light: {
    duration: 0.07,
    render: (t, n) => envelope(t, 0.07, 55, 0.0005) * (0.7 * Math.sin(sweepPhase(t, 320, 60, 0.045)) + 0.3 * n.light()),
  },
  punch_heavy: {
    duration: 0.14,
    render: (t, n) => envelope(t, 0.14, 32, 0.0005) * (0.8 * Math.sin(sweepPhase(t, 220, 35, 0.09)) + 0.35 * n.heavy()),
  },
  kick_light: {
    duration: 0.08,
    render: (t) => envelope(t, 0.08, 45, 0.0005) * 0.9 * Math.sin(sweepPhase(t, 520, 70, 0.05)),
  },
  kick_heavy: {
    duration: 0.18,
    render: (t) => envelope(t, 0.18, 26, 0.0005) * 0.95 * Math.sin(sweepPhase(t, 380, 35, 0.11)),
  },
  block: {
    duration: 0.05,
    render: (t, n) => envelope(t, 0.05, 90, 0.0005) * (0.6 * Math.sin(2 * Math.PI * 2400 * t) + 0.4 * n.light()),
  },
  special_cast: {
    duration: 0.35,
    render: (t) => envelope(t, 0.35, 6) * 0.8 * Math.sin(sweepPhase(t, 120, 1400, 0.35)),
  },
  special_hit: {
    duration: 0.3,
    render: (t, n) => envelope(t, 0.3, 18, 0.0005) * (0.7 * Math.sin(sweepPhase(t, 900, 120, 0.16)) + 0.5 * n.heavy()),
  },
  ko: {
    duration: 1.2,
    render: (t) => envelope(t, 1.2, 2.5) * 0.9 * Math.sin(sweepPhase(t, 600, 30, 1.2)),
  },
  jump: {
    duration: 0.12,
    render: (t) => envelope(t, 0.12, 20) * 0.7 * Math.sin(sweepPhase(t, 200, 700, 0.12)),
  },
  land: {
    duration: 0.13,
    render: (t, n) => envelope(t, 0.13, 35, 0.0005) * (0.9 * Math.sin(sweepPhase(t, 110, 40, 0.08)) + 0.2 * n.heavy()),
  },
  dash: {
    duration: 0.18,
    render: (t, n) => envelope(t, 0.18, 14) * 0.6 * n.dash() * Math.sin(2 * Math.PI * 900 * t),
  },
  combo_tick: {
    duration: 0.04,
    render: (t) => envelope(t, 0.04, 60, 0.0005) * 0.6 * Math.sin(2 * Math.PI * 1200 * t),
  },
  menu_move: {
    duration: 0.025,
    render: (t) => envelope(t, 0.025, 80, 0.0005) * 0.5 * Math.sin(2 * Math.PI * 900 * t),
  },
  menu_select: {
    duration: 0.12,
    render: (t) => {
      const first = t < 0.05 ? envelope(t, 0.05, 40, 0.0005) * 0.6 * Math.sin(2 * Math.PI * 900 * t) : 0;
      const second = t >= 0.06 ? envelope(t - 0.06, 0.06, 40, 0.0005) * 0.6 * Math.sin(2 * Math.PI * 1350 * t) : 0;
      return first + second;
    },
  },
};

/**
 * Génère le buffer PCM mono d'un SFX (synthèse procédurale, enveloppe exponentielle).
 * @param name Nom du SFX (`SFX_NAMES`).
 * @returns Échantillons mono à `AUDIO.sampleRate` Hz.
 */
export function synthesizeSfx(name: SfxName): Float32Array {
  const spec = SFX_SPECS[name];
  const noise: NoiseSet = { light: makeNoise(1), heavy: makeNoise(2), dash: makeNoise(3) };
  const n = Math.max(1, Math.round(spec.duration * AUDIO.sampleRate));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = spec.render(i / AUDIO.sampleRate, noise);
    out[i] = v === v ? Math.max(-1, Math.min(1, v)) : 0;
  }
  return out;
}

/** Notes (Hz) d'une boucle BGM : basse + arpège, écrites en PCM. */
type BgmSpec = { readonly duration: number; readonly bass: readonly number[]; readonly arp: readonly number[]; readonly bpm: number };

/** Table privée des BGM : 2 entrées, une par nom de `BGM_NAMES`. */
const BGM_SPECS: Record<BgmName, BgmSpec> = {
  fight_theme: { duration: 3.2, bpm: 140, bass: [55, 55, 65.4, 49], arp: [220, 261.6, 329.6, 261.6, 392, 329.6, 261.6, 196] },
  menu_theme: { duration: 4.0, bpm: 100, bass: [65.4, 82.4, 73.4, 55], arp: [523.3, 659.3, 784, 659.3] },
};

/**
 * Génère le buffer PCM mono d'une boucle BGM (basse + arpège, ~2-4 s).
 * @param name Nom du BGM (`BGM_NAMES`).
 * @returns Échantillons mono à `AUDIO.sampleRate` Hz.
 */
export function synthesizeBgm(name: BgmName): Float32Array {
  const spec = BGM_SPECS[name];
  const n = Math.round(spec.duration * AUDIO.sampleRate);
  const out = new Float32Array(n);
  const beat = 60 / spec.bpm;
  const bassStep = beat;
  const arpStep = beat / 2;
  const noise = makeNoise(7);
  for (let i = 0; i < n; i++) {
    const t = i / AUDIO.sampleRate;
    const bassIdx = Math.min(spec.bass.length - 1, Math.floor(t / bassStep));
    const bassT = t - bassIdx * bassStep;
    const bassFreq = spec.bass[bassIdx] ?? 55;
    const bass = Math.sin(2 * Math.PI * bassFreq * t) * Math.exp(-3 * bassT) * 0.5;
    const arpIdx = Math.min(spec.arp.length - 1, Math.floor(t / arpStep));
    const arpT = t - arpIdx * arpStep;
    const arpFreq = spec.arp[arpIdx] ?? 440;
    const arp = Math.sin(2 * Math.PI * arpFreq * t) * Math.exp(-6 * arpT) * 0.25;
    const hat = t % (beat / 4) < 0.01 ? noise() * 0.08 : 0;
    // Boucle sans clic : fondu de bord de 5 ms.
    const edge = Math.min(1, t / 0.005, (spec.duration - t) / 0.005);
    const v = (bass + arp + hat) * Math.max(0, edge);
    out[i] = v === v ? Math.max(-1, Math.min(1, v)) : 0;
  }
  return out;
}

/** Voix Web Audio : BufferSource → GainNode → destination. `stop()` idempotent. */
class WebAudioVoice implements AudioVoiceHandle {
  private stopped = false;
  private ended = false;
  private readonly source: AudioBufferSourceNode;
  private readonly gain: GainNode;
  private readonly ctx: AudioContext;
  private callback: () => void;

  /**
   * @param ctx Contexte audio.
   * @param buffer Source PCM.
   * @param volume Gain initial 0..1.
   * @param loop Rejoue en boucle (BGM).
   * @param callback Appelé une seule fois quand la source se termine.
   */
  constructor(ctx: AudioContext, buffer: AudioBuffer, volume: number, loop: boolean, callback: () => void) {
    this.ctx = ctx;
    this.callback = callback;
    this.source = ctx.createBufferSource();
    this.gain = ctx.createGain();
    this.source.buffer = buffer;
    this.source.loop = loop;
    this.gain.gain.value = volume;
    this.source.connect(this.gain);
    this.gain.connect(ctx.destination);
    this.source.onended = () => this.fireEnded();
    this.source.start();
  }

  /** Notifie la fin une seule fois. */
  private fireEnded(): void {
    if (this.ended) return;
    this.ended = true;
    this.callback();
  }

  /**
   * Enregistre le rappel de fin de lecture (appelé une seule fois).
   * @param callback Rappel.
   */
  onEnded(callback: () => void): void {
    this.callback = callback;
    if (this.ended) callback();
  }

  /** @param volume Gain cible 0..1 (clampé). */
  setVolume(volume: number): void {
    this.gain.gain.value = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0));
  }

  /**
   * Arrête la voix, avec fondu linéaire optionnel. Idempotent.
   * @param fadeSeconds Durée du fondu (s) ; ≤ 0 = arrêt brutal.
   */
  stop(fadeSeconds: number): void {
    if (this.stopped) return;
    this.stopped = true;
    const t = this.ctx.currentTime;
    try {
      if (fadeSeconds <= 0) {
        this.gain.gain.cancelScheduledValues(t);
        this.gain.gain.setValueAtTime(0, t);
        this.source.stop(t);
      } else {
        this.gain.gain.cancelScheduledValues(t);
        this.gain.gain.setValueAtTime(this.gain.gain.value, t);
        this.gain.gain.linearRampToValueAtTime(0, t + fadeSeconds);
        this.source.stop(t + fadeSeconds);
      }
    } catch {
      // Source déjà arrêtée : ignorer.
    }
    this.fireEnded();
  }
}

/** Backend `AudioBackend` basé sur Web Audio (contexte paresseux). */
export class WebAudioBackend implements AudioBackend {
  private ctx: AudioContext | null = null;
  private readonly buffers = new Map<AudioBufferHandle, AudioBuffer>();

  /** @returns Contexte audio, créé au premier appel. */
  private ensureCtx(): AudioContext {
    if (this.ctx === null) this.ctx = createContext();
    return this.ctx;
  }

  /**
   * Copie des échantillons mono dans un buffer audio Web Audio.
   * @param samples Échantillons mono.
   * @returns Handle avec la durée du buffer.
   */
  createBuffer(samples: Float32Array): AudioBufferHandle {
    const ctx = this.ensureCtx();
    const buffer = ctx.createBuffer(1, Math.max(1, samples.length), AUDIO.sampleRate);
    buffer.getChannelData(0).set(samples);
    const handle: AudioBufferHandle = { duration: buffer.duration };
    this.buffers.set(handle, buffer);
    return handle;
  }

  /**
   * Joue une seule fois (ou en boucle) un buffer à travers un gain dédié.
   * @param buffer Handle obtenu via `createBuffer`.
   * @param volume Gain initial 0..1.
   * @param loop Rejoue en boucle.
   * @returns Voix contrôlable (stop/setVolume/onEnded).
   */
  createVoice(buffer: AudioBufferHandle, volume: number, loop: boolean): AudioVoiceHandle {
    const ctx = this.ensureCtx();
    const source = this.buffers.get(buffer);
    if (source === undefined) {
      // Handle inconnu : voix muette, sans exception.
      return { stop: () => {}, setVolume: () => {}, onEnded: () => {} };
    }
    return new WebAudioVoice(ctx, source, Math.max(0, Math.min(1, volume)), loop, () => {});
  }

  /** Résume le contexte (à appeler sur un geste utilisateur). */
  resume(): void {
    const ctx = this.ensureCtx();
    if (ctx.state === 'suspended') void ctx.resume();
  }

  /** @returns État du contexte (`'closed'` si jamais créé). */
  state(): 'running' | 'suspended' | 'closed' {
    const state = this.ctx === null ? 'closed' : this.ctx.state;
    return state === 'running' ? 'running' : state === 'closed' ? 'closed' : 'suspended';
  }

  /** Ferme le contexte (idempotent). */
  close(): void {
    if (this.ctx === null) return;
    const ctx = this.ctx;
    this.ctx = null;
    void ctx.close();
  }
}

