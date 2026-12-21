/**
 * Gestionnaire audio (T-019) : SFX + BGM, volumes master/sfx/bgm, pool de sources.
 * - DOM-free au niveau module : le contexte Web Audio n'est créé que via un `AudioBackend`
 *   injecté (`createAudioManager()` renvoie `null` hors navigateur) ;
 * - les SFX sont synthétisés une seule fois (buffer mis en cache par nom) puis rejoués
 *   via un pool round-robin de `AUDIO.sfxPoolSize` sources par nom : aucun glitch au rejeu rapide ;
 * - volumes clampés [0,1], NaN → 0 ; volume effectif SFX = master × sfx, BGM = master × bgm,
 *   recalculé et propagé aux voix actives à chaque changement ;
 * - toutes les méthodes publiques sont sûres à appeler avant `init()` / après `dispose()` (no-op).
 */
import { AUDIO, SFX_NAMES, BGM_NAMES } from '../config/GameConfig';
import { WebAudioBackend, isWebAudioAvailable, synthesizeSfx, synthesizeBgm } from './WebAudioBackend';

/** Nom d'un effet sonore jouable (dérivé de `SFX_NAMES`). */
export type SfxName = (typeof SFX_NAMES)[number];
/** Nom d'une musique jouable (dérivé de `BGM_NAMES`). */
export type BgmName = (typeof BGM_NAMES)[number];

/** Buffer audio immuable (PCM), abstraction du `AudioBuffer` natif. */
export interface AudioBufferHandle {
  /** Durée du buffer en secondes. */
  readonly duration: number;
}

/** Voix (source unique) contrôlable : arrêt fondu, volume, fin de lecture. */
export interface AudioVoiceHandle {
  /** Arrête la voix ; `fadeSeconds ≤ 0` = arrêt brutal. Idempotent. */
  stop(fadeSeconds: number): void;
  /** Fixe le gain 0..1 (clampé). */
  setVolume(volume: number): void;
  /** Enregistre le rappel de fin de lecture (appelé une seule fois). */
  onEnded(callback: () => void): void;
}

/** Backend audio : création de buffers/voix, cycle de vie du contexte. */
export interface AudioBackend {
  /** Copie des échantillons mono dans un buffer. */
  createBuffer(samples: Float32Array): AudioBufferHandle;
  /** Crée une voix (une source) à partir d'un buffer. */
  createVoice(buffer: AudioBufferHandle, volume: number, loop: boolean): AudioVoiceHandle;
  /** Résume le contexte (geste utilisateur). */
  resume(): void;
  /** État du contexte. */
  state(): 'running' | 'suspended' | 'closed';
  /** Ferme le contexte (idempotent). */
  close(): void;
}

/** Normalise un volume : clamp [0,1], NaN/Infinity → 0. */
function clampVolume(volume: number): number {
  if (!Number.isFinite(volume)) return 0;
  return Math.min(1, Math.max(0, volume));
}

/** Slot d'un pool : voix active ou `null` si libre. */
type Slot = AudioVoiceHandle | null;

/** Gestionnaire audio complet (SFX poolés + une voix BGM avec fondu de changement). */
export class AudioManager {
  private readonly backend: AudioBackend;
  private readonly buffers = new Map<string, AudioBufferHandle>();
  private readonly pools = new Map<SfxName, Slot[]>();
  private readonly cursors = new Map<SfxName, number>();
  private bgmVoice: Slot = null;
  private bgmName: BgmName | null = null;
  private masterVolume: number;
  private sfxVolume: number;
  private bgmVolume: number;
  private initialized = false;
  private disposed = false;

  /**
   * @param backend Backend audio injecté (Web Audio ou faux backend de test).
   */
  constructor(backend: AudioBackend) {
    this.backend = backend;
    this.masterVolume = clampVolume(AUDIO.master);
    this.sfxVolume = clampVolume(AUDIO.sfx);
    this.bgmVolume = clampVolume(AUDIO.bgm);
  }

  /**
   * Génère les buffers de tous les SFX/BGM et alloue les pools. Idempotent.
   * @returns void.
   */
  init(): void {
    if (this.initialized || this.disposed) return;
    this.initialized = true;
    for (const name of SFX_NAMES) {
      this.buffers.set(name, this.backend.createBuffer(synthesizeSfx(name)));
      this.pools.set(name, new Array<Slot>(AUDIO.sfxPoolSize).fill(null));
      this.cursors.set(name, 0);
    }
    for (const name of BGM_NAMES) {
      this.buffers.set(name, this.backend.createBuffer(synthesizeBgm(name)));
    }
  }

  /**
   * À appeler sur un geste utilisateur : résume le contexte puis initialise (idempotent).
   * @returns void.
   */
  unlock(): void {
    if (this.disposed) return;
    this.backend.resume();
    this.init();
  }

  /**
   * Joue un effet sonore (no-op si non initialisé ou après `dispose()` ; ne jette jamais).
   * @param name Nom du SFX.
   * @returns void.
   */
  playSfx(name: SfxName): void {
    if (this.disposed || !this.initialized) return;
    const buffer = this.buffers.get(name);
    const pool = this.pools.get(name);
    if (buffer === undefined || pool === undefined) return;
    const size = pool.length;
    if (size === 0) return;
    const cursor = this.cursors.get(name) ?? 0;
    const index = cursor % size;
    this.cursors.set(name, (index + 1) % size);
    const previous = pool[index] ?? null;
    if (previous !== null) previous.stop(AUDIO.sfxFadeSeconds);
    const voice = this.backend.createVoice(buffer, this.masterVolume * this.sfxVolume, false);
    pool[index] = voice;
    voice.onEnded(() => {
      if (pool[index] === voice) pool[index] = null;
    });
  }

  /**
   * Joue une musique en boucle. No-op si le même thème est déjà en cours ;
   * un changement de nom fond l'ancien thème sur `AUDIO.bgmFadeSeconds`.
   * @param name Nom du BGM.
   * @returns void.
   */
  playBgm(name: BgmName): void {
    if (this.disposed || !this.initialized) return;
    const current = this.bgmVoice;
    if (this.bgmName === name && current !== null) return;
    const buffer = this.buffers.get(name);
    if (buffer === undefined) return;
    if (current !== null) current.stop(AUDIO.bgmFadeSeconds);
    const voice = this.backend.createVoice(buffer, this.masterVolume * this.bgmVolume, true);
    this.bgmVoice = voice;
    this.bgmName = name;
    voice.onEnded(() => {
      if (this.bgmVoice === voice) {
        this.bgmVoice = null;
        this.bgmName = null;
      }
    });
  }

  /** Arrête la musique en cours (fondu `AUDIO.bgmFadeSeconds`). Idempotent. @returns void. */
  stopBgm(): void {
    const current = this.bgmVoice;
    this.bgmVoice = null;
    this.bgmName = null;
    if (current !== null) current.stop(AUDIO.bgmFadeSeconds);
  }

  /**
   * Fixe le volume master (clamp [0,1], NaN → 0) et le propage aux voix actives.
   * @param volume Volume 0..1.
   * @returns void.
   */
  setMasterVolume(volume: number): void {
    this.masterVolume = clampVolume(volume);
    this.propagate();
  }

  /**
   * Fixe le volume du bus SFX (clamp [0,1], NaN → 0) et le propage aux voix actives.
   * @param volume Volume 0..1.
   * @returns void.
   */
  setSfxVolume(volume: number): void {
    this.sfxVolume = clampVolume(volume);
    this.propagate();
  }

  /**
   * Fixe le volume du bus BGM (clamp [0,1], NaN → 0) et le propage à la voix active.
   * @param volume Volume 0..1.
   * @returns void.
   */
  setBgmVolume(volume: number): void {
    this.bgmVolume = clampVolume(volume);
    this.propagate();
  }

  /** @returns Volume master effectif (0..1). */
  getMasterVolume(): number {
    return this.masterVolume;
  }

  /** @returns Volume du bus SFX (0..1). */
  getSfxVolume(): number {
    return this.sfxVolume;
  }

  /** @returns Volume du bus BGM (0..1). */
  getBgmVolume(): number {
    return this.bgmVolume;
  }

  /**
   * Nombre de voix SFX actives pour un nom (slots non libérés du pool).
   * @param name Nom du SFX.
   * @returns Nombre de voix (0 si inconnu ou non initialisé).
   */
  activeSfxVoices(name: SfxName): number {
    const pool = this.pools.get(name);
    if (pool === undefined) return 0;
    let count = 0;
    for (const slot of pool) if (slot !== null) count++;
    return count;
  }

  /** Propage les volumes effectifs (master × bus) aux voix SFX et BGM actives. */
  private propagate(): void {
    const sfx = this.masterVolume * this.sfxVolume;
    const bgm = this.masterVolume * this.bgmVolume;
    for (const pool of this.pools.values()) {
      for (const slot of pool) if (slot !== null) slot.setVolume(sfx);
    }
    if (this.bgmVoice !== null) this.bgmVoice.setVolume(bgm);
  }

  /**
   * Libère le gestionnaire : arrête la musique, ferme le backend une seule fois. Idempotent.
   * @returns void.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const current = this.bgmVoice;
    this.bgmVoice = null;
    this.bgmName = null;
    if (current !== null) current.stop(0);
    for (const pool of this.pools.values()) pool.fill(null);
    this.buffers.clear();
    this.backend.close();
  }
}

/**
 * Crée un gestionnaire audio branché sur Web Audio.
 * @returns Un `AudioManager`, ou `null` si Web Audio est indisponible (Node, SSR).
 */
export function createAudioManager(): AudioManager | null {
  return isWebAudioAvailable() ? new AudioManager(new WebAudioBackend()) : null;
}

/**
 * Crée un gestionnaire audio avec un backend fourni (tests, backends alternatifs).
 * @param backend Backend audio injecté.
 * @returns Un `AudioManager`.
 */
export function createAudioManagerWith(backend: AudioBackend): AudioManager {
  return new AudioManager(backend);
}