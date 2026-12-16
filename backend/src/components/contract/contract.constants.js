export const CONTRACT_STATUS = {
  DRAFT: "draft",
  ACTIVE: "active",
  COMPLETED: "completed",
  CANCELLED: "cancelled"
};

export const CONTRACT_STATUSES = Object.values(CONTRACT_STATUS);

/** Libellés affichés dans l'historique des modifications. */
export const CONTRACT_STATUS_LABELS = {
  [CONTRACT_STATUS.DRAFT]: "Brouillon",
  [CONTRACT_STATUS.ACTIVE]: "Actif",
  [CONTRACT_STATUS.COMPLETED]: "Terminé",
  [CONTRACT_STATUS.CANCELLED]: "Annulé"
};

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

/**
 * Motif d'annulation d'un contrat (obligatoire). Le code sert aux suivis
 * (ex. contrats annulés pour non-paiement) ; `CancellationReason` garde les
 * précisions saisies, obligatoires pour « Autre ».
 */
export const CANCELLATION_REASON = {
  NON_PAYMENT: "non_payment",
  CLIENT_REQUEST: "client_request",
  MOVED: "moved",
  SERVICE_ISSUE: "service_issue",
  ENTRY_ERROR: "entry_error",
  OTHER: "other"
};

export const CANCELLATION_REASON_LABELS = {
  [CANCELLATION_REASON.NON_PAYMENT]: "Non-paiement",
  [CANCELLATION_REASON.CLIENT_REQUEST]: "Demande du client",
  [CANCELLATION_REASON.MOVED]: "Déménagement ou propriété vendue",
  [CANCELLATION_REASON.SERVICE_ISSUE]: "Insatisfaction ou problème de service",
  [CANCELLATION_REASON.ENTRY_ERROR]: "Erreur de saisie ou doublon",
  [CANCELLATION_REASON.OTHER]: "Autre"
};

export const CANCELLATION_REASONS = Object.values(CANCELLATION_REASON);

export const CANCELLATION_REASON_MAX_LENGTH = 1000;
