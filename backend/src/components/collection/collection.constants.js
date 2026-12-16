/**
 * Gestion des impayés (recouvrement).
 *
 * Un contrat est « en souffrance » quand son paiement est en retard
 * (Invoice `overdue` : un versement ou le paiement unique a dépassé son
 * échéance, voir le cron « overdue »).
 */

/**
 * Rappels de paiement automatiques par courriel (clé Settings `payment_reminders`).
 * DÉSACTIVÉS par défaut : décision de Sébastien (16 déc.), on les active dans
 * Paramètres › Rappels quand on est prêt.
 */
export const DEFAULT_PAYMENT_REMINDER_SETTINGS = {
  enabled: false,
  /** Premier rappel N jours après l'échéance manquée. */
  firstDelayDays: 3,
  /** Rappels suivants tous les N jours. */
  repeatEveryDays: 14,
  /** Nombre maximum de rappels automatiques pour une même échéance. */
  maxReminders: 3
};

export const PAYMENT_REMINDER_LIMITS = {
  firstDelayDays: { min: 0, max: 90 },
  repeatEveryDays: { min: 1, max: 90 },
  maxReminders: { min: 1, max: 10 }
};

/** Origine d'un rappel : envoyé par l'admin depuis la fiche, ou par la tâche quotidienne. */
export const REMINDER_ORIGIN = {
  MANUAL: "manual",
  AUTOMATIC: "automatic"
};

export const SUSPENSION_REASON_MAX_LENGTH = 500;
