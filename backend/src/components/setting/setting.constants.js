/** Clés de la table Settings. */
export const SETTING_KEYS = {
  CONTRACT_TERMS: "contract_terms",
  /** Dépôt par défaut des routes : { label, placeId, latitude, longitude, locationUpdatedAt }. */
  ROUTE_DEPOT: "route_depot",
  /** Paramètres de l'optimiseur : durées par revêtement, facteurs par taille, heure de départ. */
  ROUTE_OPTIMIZATION: "route_optimization",
  /** Suivi des tracteurs : conservation des positions, traînée sur la carte (voir DEFAULT_TRACKING_SETTINGS). */
  TRACKING: "tracking",
  /** Numéros de taxes de l'entreprise imprimés sur les contrats et factures : { tpsNumber, tvqNumber }. */
  TAX_NUMBERS: "tax_numbers",
  /** Calendrier de versements copié sur chaque nouveau contrat : [{ month, day, percent }] ; vide = paiement unique. */
  PAYMENT_SCHEDULE: "payment_schedule",
  /** Rappels de paiement automatiques (impayés) : voir DEFAULT_PAYMENT_REMINDER_SETTINGS, désactivés par défaut. */
  PAYMENT_REMINDERS: "payment_reminders"
};

/**
 * Formats officiels : TPS = numéro d'entreprise (9 chiffres) + RT + 4 chiffres,
 * TVQ = 10 chiffres + TQ + 4 chiffres. Espaces et tirets tolérés à la saisie.
 */
export const TAX_NUMBER_FORMATS = {
  tpsNumber: { label: "Numéro de TPS", pattern: /^(\d{9})RT(\d{4})$/, example: "123456789 RT0001" },
  tvqNumber: { label: "Numéro de TVQ", pattern: /^(\d{10})TQ(\d{4})$/, example: "1234567890 TQ0001" }
};
