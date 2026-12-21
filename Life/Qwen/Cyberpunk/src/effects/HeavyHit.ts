/**
 * Décision « coup lourd » (T-017).
 * Helper pur centralisé : `HitEvent.move` ne porte pas la famille du coup,
 * on déduit donc la lourdeur du seuil de dégâts `SCREEN_FX.heavyDamageThreshold`
 * (= DAMAGE.heavy), en excluant tout coup bloqué (blocked).
 */
import { SCREEN_FX } from '../config/GameConfig';

/**
 * Indique si un coup mérite un retour « lourd » (shake + flash blanc).
 * @param damage Dégâts bruts de l'événement d'impact.
 * @param blocked Le coup a été bloqué en garde (alors jamais « lourd »).
 * @returns true si `damage >= SCREEN_FX.heavyDamageThreshold` et non bloqué.
 */
export function isHeavyHit(damage: number, blocked: boolean): boolean {
  return !blocked && damage >= SCREEN_FX.heavyDamageThreshold;
}
