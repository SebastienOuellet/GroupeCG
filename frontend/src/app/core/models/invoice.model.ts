import { Client, Contract, ContractInstallment, ContractInstallmentDraft, ContractItem } from "./domain.model";

export type InvoiceStatus = "draft" | "sent" | "paid" | "overdue" | "cancelled";

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: "Brouillon",
  sent: "Envoyée",
  paid: "Payée",
  overdue: "En souffrance",
  cancelled: "Annulée"
};

/** contract = montant à payer d'un contrat ; service = travaux hors contrat. */
export type InvoiceType = "contract" | "service";

export const INVOICE_TYPE_LABELS: Record<InvoiceType, string> = {
  contract: "Contrat",
  service: "Service"
};

/** Vocabulaire côté fiche contrat : le contrat fait office de facture. */
export const CONTRACT_PAYMENT_LABELS: Record<InvoiceStatus, string> = {
  draft: "À envoyer",
  sent: "À payer",
  paid: "Payé",
  overdue: "En souffrance",
  cancelled: "Annulé"
};

/** Envoyée au client, pas encore payée : encore modifiable (on la renvoie ensuite au client). */
export const ISSUED_STATUSES: InvoiceStatus[] = ["sent", "overdue"];

export interface InvoiceLine {
  Id: number;
  Description: string;
  Quantity: string;
  UnitPrice: string;
  LineTotal: string;
  SortOrder: number;
}

export interface Invoice {
  Id: number;
  Type: InvoiceType;
  ClientId: number;
  /** Null pour une facture de service. */
  ContractId: number | null;
  InvoiceNumber: string;
  /** Montants DECIMAL renvoyés en chaîne par PostgreSQL. Amount = total taxes incluses. */
  Subtotal: string;
  TpsAmount: string;
  TvqAmount: string;
  Amount: string;
  Status: InvoiceStatus;
  IssuedAt: string | null;
  DueDate: string | null;
  PaidAt: string | null;
  CancelledAt: string | null;
  /** Courriel du destinataire si envoyée par l'application. */
  SentToEmail: string | null;
  ReplacesInvoiceId: number | null;
  Notes: string | null;
  Client?: Client;
  Contract?: Contract | null;
  Lines?: InvoiceLine[];
  /** Liste des factures : montant déjà encaissé (payée = tout ; sinon versements reçus). */
  ReceivedAmount?: string;
  /** Facture de service (fiche facture) : versements ; vide = paiement unique. Ceux d'un contrat sont sur le contrat. */
  Installments?: ContractInstallment[];
  ReplacesInvoice?: { Id: number; InvoiceNumber: string } | null;
}

/** Modification d'une facture : `items` et `installments` pour une facture de service seulement. */
export interface InvoiceUpdate {
  dueDate?: string | null;
  notes?: string | null;
  items?: ContractItem[];
  installments?: ContractInstallmentDraft[];
}

/** Versement (ou paiement unique) à recevoir : page Factures › Suivi des versements. */
export interface ReceivableInstallment {
  Invoice: { Id: number; InvoiceNumber: string; Type: InvoiceType; Status: InvoiceStatus };
  Contract: { Id: number; Reference: string; Suspended: boolean } | null;
  Client: Pick<Client, "Id" | "ClientNumber" | "FirstName" | "LastName" | "CompanyName" | "Phone" | "Email"> | null;
  /** null = paiement unique (pas de versement). */
  InstallmentId: number | null;
  DueDate: string;
  Amount: string;
  Percent: string;
  /** Nombre de versements du paiement ; 0 = paiement unique. */
  InstallmentCount: number;
  late: boolean;
  daysLate: number;
  daysUntil: number;
}
