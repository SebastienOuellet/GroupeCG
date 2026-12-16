/**
 * Historique des modifications : chaque action sur un contrat ou une facture
 * ajoute une ligne (jamais modifiée ni effacée par l'app).
 */
export const HISTORY_ACTION = {
  CONTRACT_CREATED: "contract_created",
  CONTRACT_UPDATED: "contract_updated",
  CONTRACT_CANCELLED: "contract_cancelled",
  CONTRACT_REACTIVATED: "contract_reactivated",
  CONTRACT_DELETED: "contract_deleted",
  CONTRACT_EMAILED: "contract_emailed",
  INSTALLMENTS_UPDATED: "installments_updated",
  INSTALLMENT_PAID: "installment_paid",
  INSTALLMENT_UNPAID: "installment_unpaid",
  INVOICE_CREATED: "invoice_created",
  INVOICE_MARKED_SENT: "invoice_marked_sent",
  INVOICE_UPDATED: "invoice_updated",
  INVOICE_PAID: "invoice_paid",
  INVOICE_CANCELLED: "invoice_cancelled",
  INVOICE_REPLACED: "invoice_replaced",
  /** Impayés (composant collection) */
  SERVICE_SUSPENDED: "service_suspended",
  SERVICE_RESUMED: "service_resumed",
  PAYMENT_REMINDER_SENT: "payment_reminder_sent"
};

export const HISTORY_ACTIONS = Object.values(HISTORY_ACTION);

/** Auteur affiché quand l'action ne vient pas d'un utilisateur (script, cron). */
export const SYSTEM_ACTOR_NAME = "Système";
