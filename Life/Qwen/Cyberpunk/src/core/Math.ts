/**
 * Utilitaires mathématiques purs pour le jeu (T-002).
 * Aucune dépendance externe. Les fonctions chaudes (clamp, lerp, easings, approach)
 * retournent des nombres et n'allouent pas d'objet.
 */

/** Vecteur 2D simple (positions, vélocités, offsets). */
export type Vec2 = { x: number; y: number };

/**
 * Crée un nouveau vecteur.
 * @param x Composante horizontale.
 * @param y Composante verticale.
 * @returns Nouveau {@link Vec2} alloué.
 */
export function vec2(x: number, y: number): Vec2 {
  return { x, y };
}

/**
 * Ajoute `b` à `a` sans allouer (résultat écrit dans `out`).
 * @param out Vecteur de destination (muté).
 * @param a Vecteur source.
 * @param b Vecteur à ajouter.
 * @returns `out`, pour chaînage.
 */
export function addVec2(out: Vec2, a: Vec2, b: Vec2): Vec2 {
  out.x = a.x + b.x;
  out.y = a.y + b.y;
  return out;
}

/**
 * Soustrait `b` de `a` sans allouer (résultat écrit dans `out`).
 * @param out Vecteur de destination (muté).
 * @param a Vecteur minué.
 * @param b Vecteur à soustraire.
 * @returns `out`, pour chaînage.
 */
export function subVec2(out: Vec2, a: Vec2, b: Vec2): Vec2 {
  out.x = a.x - b.x;
  out.y = a.y - b.y;
  return out;
}

/**
 * Multiplie `a` par un scalaire sans allouer (résultat écrit dans `out`).
 * @param out Vecteur de destination (muté).
 * @param a Vecteur à scaler.
 * @param s Scalaire.
 * @returns `out`, pour chaînage.
 */
export function scaleVec2(out: Vec2, a: Vec2, s: number): Vec2 {
  out.x = a.x * s;
  out.y = a.y * s;
  return out;
}

/**
 * Borne une valeur dans un intervalle inclusif.
 * @param value Valeur à borner.
 * @param min Borne basse.
 * @param max Borne haute.
 * @returns `value` borné entre `min` et `max`.
 */
export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/**
 * Interpolation linéaire.
 * @param a Valeur de départ.
 * @param b Valeur d'arrivée.
 * @param t Facteur d'interpolation (0 = `a`, 1 = `b`).
 * @returns Valeur interpolée.
 */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Easing quadratique en accélération.
 * @param t Progression normalisée (0..1).
 * @returns Progression accélérée (0..1).
 */
export function easeInQuad(t: number): number {
  return t * t;
}

/**
 * Easing quadratique en décélération.
 * @param t Progression normalisée (0..1).
 * @returns Progression ralentie (0..1).
 */
export function easeOutQuad(t: number): number {
  return 1 - (1 - t) * (1 - t);
}

/**
 * Easing quadratique symétrique (accélère puis ralentit).
 * @param t Progression normalisée (0..1).
 * @returns Progression (0..1).
 */
export function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
}

/**
 * Easing cubique en accélération.
 * @param t Progression normalisée (0..1).
 * @returns Progression accélérée (0..1).
 */
export function easeInCubic(t: number): number {
  return t * t * t;
}

/**
 * Easing cubique en décélération.
 * @param t Progression normalisée (0..1).
 * @returns Progression ralentie (0..1).
 */
export function easeOutCubic(t: number): number {
  const u = 1 - t;
  return 1 - u * u * u;
}

/**
 * Easing cubique symétrique (accélère puis ralentit).
 * @param t Progression normalisée (0..1).
 * @returns Progression (0..1).
 */
export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/**
 * Easing "back" en décélération : dépasse légèrement la cible puis revient.
 * @param t Progression normalisée (0..1).
 * @returns Progression (0..1), avec léger overshoot vers ~1.1 autour de t ≈ 0.7.
 */
export function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const u = t - 1;
  return 1 + c3 * u * u * u + c1 * u * u;
}

/**
 * Easing exponentiel en décélération : très rapide au début, s'apaise vers la fin.
 * @param t Progression normalisée (0..1).
 * @returns Progression (0..1).
 */
export function easeOutExpo(t: number): number {
  return t >= 1 ? 1 : 1 - 2 ** (-10 * t);
}

/**
 * Courbe « ressort » (V2.2) : voyage en ease-out cubic jusqu'à la cible, avec
 * un dépassement (overshoot) de `overshoot` au pic (`peak`), puis une queue
 * linéaire de `tail` (progression normalisée) qui retombe exactement à 1.
 * Utilisée pour le snap d'un coup à l'impact.
 * @param t Progression normalisée (clampée dans [0, 1]).
 * @param overshoot Amplitude du dépassement (0.15 = +15 % au pic).
 * @param peak Progression (0..1) du pic (frame d'impact).
 * @param tail Longueur normalisée de la queue après le pic (≤ 1 - peak).
 * @returns Progression (0 → 1, bosse > 1 autour de `peak`).
 */
export function springOvershoot(t: number, overshoot: number, peak: number, tail: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const p = peak <= 0 ? 1 : Math.min(peak, 1);
  // La cible (1) est atteinte exactement en t = p : le pic dépasse 1 de `overshoot`.
  const base = easeOutCubic(Math.min(t / p, 1));
  const w = tail <= 0 ? 0 : Math.min(tail, 1 - p);
  // Bosse lisse : sin² jusqu'au pic, puis retombe linéairement sur `w`.
  const bump = t <= p
    ? Math.sin((Math.PI * t) / (2 * p)) ** 2
    : Math.max(0, 1 - (t - p) / w);
  return base + overshoot * Math.max(0, bump);
}

/**
 * Nombre aléatoire dans `[0, max)` (alias de {@link randRange} avec min = 0).
 * @param max Borne haute (exclue).
 * @returns Valeur aléatoire.
 */
export function rand(max: number): number {
  return Math.random() * max;
}

/**
 * Nombre aléatoire uniformément réparti dans `[min, max)`.
 * @param min Borne basse (incluse).
 * @param max Borne haute (exclue).
 * @returns Valeur aléatoire.
 */
export function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

/**
 * Rapproche `current` de `target` d'au plus `maxDelta`, sans dépasser la cible.
 * @param current Valeur courante.
 * @param target Valeur cible.
 * @param maxDelta Pas maximal (doit être >= 0).
 * @returns Valeur approchée.
 */
export function approach(current: number, target: number, maxDelta: number): number {
  const diff = target - current;
  if (Math.abs(diff) <= maxDelta) return target;
  return current + Math.sign(diff) * maxDelta;
}

/**
 * Distance euclidienne entre deux points.
 * @param ax Abscisse du point A.
 * @param ay Ordonnée du point A.
 * @param bx Abscisse du point B.
 * @param by Ordonnée du point B.
 * @returns Distance entre A et B.
 */
export function distance(ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  return Math.hypot(dx, dy);
}
