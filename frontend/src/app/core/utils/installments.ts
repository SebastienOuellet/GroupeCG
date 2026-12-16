/**
 * Calculs partagés des versements (Paramètres › Versements et fiche contrat).
 * Le serveur revalide tout : ces fonctions servent l'affichage et la saisie.
 */

/** Juillet à décembre = année de début de saison ; janvier à juin = année suivante. */
export const SEASON_FIRST_MONTH = 7;

export const MAX_INSTALLMENTS = 12;

export const MONTH_NAMES = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre"
];

/** Parts égales à 2 décimales, le dernier versement prend l'arrondi (3 → 33,33 / 33,33 / 33,34). */
export function evenPercents(count: number): number[] {
  if (count <= 0) return [];
  const base = Math.floor(10000 / count) / 100;
  const parts = Array.from({ length: count }, () => base);
  parts[count - 1] = Math.round((100 - base * (count - 1)) * 100) / 100;
  return parts;
}

/** Somme des pourcentages, sans erreurs d'arrondi des flottants. */
export function percentTotal(percents: (number | string)[]): number {
  return percents.reduce<number>((sum, value) => sum + Math.round(Number(value || 0) * 100), 0) / 100;
}

/** 33.3 → « 33,3 % » */
export function formatPercent(value: number | string): string {
  return `${String(Number(value)).replace(".", ",")} %`;
}

/** Date d'un versement du calendrier par défaut pour une saison (AAAA-MM-JJ). */
export function scheduleDate(month: number, day: number, seasonStartYear: number): string {
  const year = month >= SEASON_FIRST_MONTH ? seasonStartYear : seasonStartYear + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** « 2026-10-15 » → « 15 oct. 2026 » */
export function formatShortDate(date: string | null | undefined): string {
  if (!date) return "—";
  const [year, month, day] = date.slice(0, 10).split("-").map(Number);
  return `${day === 1 ? "1er" : day} ${MONTH_NAMES[month - 1]} ${year}`;
}
