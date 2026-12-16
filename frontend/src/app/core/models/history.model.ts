/** Champ modifié : valeurs telles qu'affichées (null = vide). */
export interface HistoryChange {
  field: string;
  label: string;
  before: string | null;
  after: string | null;
}

/** Une ligne de l'historique des modifications d'un contrat ou d'une facture (jamais modifiée ni effacée). */
export interface ChangeHistoryEntry {
  Id: number;
  ContractId: number | null;
  InvoiceId: number | null;
  Action: string;
  Summary: string;
  Changes: HistoryChange[] | null;
  Reason: string | null;
  UserId: number | null;
  UserName: string | null;
  createdAt: string;
}

export const HISTORY_ACTION_LABELS: Record<string, string> = {
  contract_created: "Création",
  contract_updated: "Modification",
  contract_cancelled: "Annulation",
  contract_reactivated: "Réactivation",
  contract_deleted: "Suppression",
  contract_emailed: "Envoi par courriel",
  installments_updated: "Versements",
  installment_paid: "Versement reçu",
  installment_unpaid: "Réception annulée",
  invoice_created: "Montant établi",
  invoice_marked_sent: "Marqué envoyé",
  invoice_updated: "Modification",
  invoice_paid: "Paiement",
  invoice_cancelled: "Annulation",
  invoice_replaced: "Remplacement",
  service_suspended: "Service suspendu",
  service_resumed: "Service repris",
  payment_reminder_sent: "Rappel de paiement"
};

/** Motifs d'annulation d'un contrat (mêmes codes que le serveur, CANCELLATION_REASON). */
export type CancellationReasonCode = "non_payment" | "client_request" | "moved" | "service_issue" | "entry_error" | "other";

export const CANCELLATION_REASONS: { code: CancellationReasonCode; label: string }[] = [
  { code: "non_payment", label: "Non-paiement" },
  { code: "client_request", label: "Demande du client" },
  { code: "moved", label: "Déménagement ou propriété vendue" },
  { code: "service_issue", label: "Insatisfaction ou problème de service" },
  { code: "entry_error", label: "Erreur de saisie ou doublon" },
  { code: "other", label: "Autre" }
];

export const cancellationReasonLabel = (code: string | null | undefined): string =>
  CANCELLATION_REASONS.find((reason) => reason.code === code)?.label ?? code ?? "";
