import { TIMING } from '../config/GameConfig';

/** Nombre maximum de pas de simulation par frame (clamp anti "spiral of death"). */
const MAX_STEPS_PER_FRAME = 5;
/** Fenêtre de mesure FPS (en secondes). */
const FPS_WINDOW = 1;

/**
 * Boucle de jeu à pas fixe (accumulateur).
 *
 * La simulation est appelée un nombre entier de fois par frame, avec un `dt`
 * constant (`TIMING.fixedDt`), garantissant une physique déterministe et une
 * stabilité à 60 Hz quelle que soit la fréquence de l'écran. Le temps restant
 * dans l'accumulateur est exposé en `alpha` (0..1) pour l'interpolation du
 * rendu. Aucune allocation n'est faite dans la boucle.
 */
export class Loop {
  private readonly updateFn: (dt: number) => void;
  private readonly renderFn: (alpha: number) => void;

  private accumulator = 0;
  private lastTime = -1;
  private running = false;
  private rafId = 0;

  /** Fenêtre circulaire des horodatages de frames (mesure FPS). */
  private readonly frameTimes = new Float64Array(FPS_WINDOW * TIMING.fixedStepHz * 2);
  private frameTimeCount = 0;
  private frameTimeHead = 0;
  private fps = 0;

  /**
   * @param update Appelé un nombre entier de fois par frame avec `TIMING.fixedDt`.
   * @param render Appelé une fois par frame ; `alpha` = temps restant / pas fixe.
   */
  constructor(update: (dt: number) => void, render: (alpha: number) => void) {
    this.updateFn = update;
    this.renderFn = render;
  }

  /** Démarre la boucle. Sans effet si déjà lancée. */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = -1;
    this.accumulator = 0;
    this.rafId = requestAnimationFrame(this.tick);
  }

  /** Arrête la boucle (annule le `requestAnimationFrame` en attente). */
  stop(): void {
    if (!this.running) return;
    this.running = false;
    cancelAnimationFrame(this.rafId);
    this.lastTime = -1;
  }

  /** `true` si la boucle tourne. */
  isRunning(): boolean {
    return this.running;
  }

  /** FPS mesurés sur ~1 seconde glissante (0 tant qu'aucune frame n'est mesurée). */
  getFps(): number {
    return this.fps;
  }

  private readonly tick = (now: number): void => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.tick);

    if (this.lastTime < 0) {
      this.lastTime = now;
      return;
    }

    // Temps écoulé en secondes, borné pour éviter l'accumulation indéfinie
    // (onglet en arrière-plan, breakpoint, gc pause...).
    let elapsed = (now - this.lastTime) / 1000;
    this.lastTime = now;
    if (elapsed > TIMING.maxFrameTime) elapsed = TIMING.maxFrameTime;
    if (elapsed < 0) elapsed = 0;

    this.accumulator += elapsed;
    this.recordFrame(now);

    let steps = 0;
    while (this.accumulator >= TIMING.fixedDt && steps < MAX_STEPS_PER_FRAME) {
      this.updateFn(TIMING.fixedDt);
      this.accumulator -= TIMING.fixedDt;
      steps++;
    }
    // Si le clamp a été atteint, on jette le temps excédentaire : mieux vaut
    // ralentir la simulation que de tenter de rattraper un retard.
    if (steps === MAX_STEPS_PER_FRAME && this.accumulator >= TIMING.fixedDt) {
      this.accumulator = 0;
    }

    this.renderFn(this.accumulator / TIMING.fixedDt);
  };

  private recordFrame(now: number): void {
    const capacity = this.frameTimes.length;
    this.frameTimes[this.frameTimeHead] = now;
    this.frameTimeHead = (this.frameTimeHead + 1) % capacity;
    if (this.frameTimeCount < capacity) this.frameTimeCount++;

    if (this.frameTimeCount < capacity) return;
    // La frame la plus ancienne est celle pointée par la tête.
    const oldest = this.frameTimes[this.frameTimeHead] ?? now;
    const span = (now - oldest) / 1000;
    this.fps = span > 0 ? (this.frameTimeCount - 1) / span : 0;
  }
}
