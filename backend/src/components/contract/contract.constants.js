export const CONTRACT_STATUS = {
  DRAFT: "draft",
  ACTIVE: "active",
  COMPLETED: "completed",
  CANCELLED: "cancelled"
};

export const CONTRACT_STATUSES = Object.values(CONTRACT_STATUS);

/**
 * Versements (paiements partiels) d'un contrat.
 * Un contrat sans versement se paie en un seul montant, à l'échéance du paiement.
 * Avec versements, la somme des pourcentages fait 100 % et l'échéance du
 * paiement suit le prochain versement non payé (retard = versement échu).
 */
export const INSTALLMENT_LIMITS = {
  MAX_COUNT: 12,
  TOTAL_PERCENT: 100
};

/**
 * Les mois de juillet à décembre tombent dans l'année de début de saison,
 * janvier à juin dans l'année suivante (saison 2026-2027 : 15 oct. 2026, 15 janv. 2027).
 */
export const SEASON_FIRST_MONTH = 7;

/**
 * Calendrier par défaut copié sur chaque nouveau contrat (Paramètres › Versements
 * le remplace). Liste vide = paiement unique.
 */
export const DEFAULT_PAYMENT_SCHEDULE = [
  { month: 10, day: 15, percent: 50 },
  { month: 1, day: 15, percent: 50 }
];
