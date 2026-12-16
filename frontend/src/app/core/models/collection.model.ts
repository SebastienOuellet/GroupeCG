import { Contract } from "./domain.model";
import { InvoiceStatus } from "./invoice.model";

/**
 * Situation de paiement d'un contrat (impayés) : en souffrance quand un
 * versement, ou le paiement unique, a dépassé son échéance.
 * Montants DECIMAL en chaîne ("123.45").
 */
export interface CollectionItem {
  Contract: Contract;
  Invoice: { Id: number; InvoiceNumber: string; Status: InvoiceStatus; Amount: string; DueDate: string | null; IssuedAt: string | null } | null;
  overdue: boolean;
  /** Échu et non payé. */
  amountDue: string;
  /** Tout ce qui reste à payer. */
  balance: string;
  daysLate: number;
  dueDate: string | null;
  suspended: boolean;
  hasEmail: boolean;
  /** Rappels envoyés pour l'échéance actuelle. */
  remindersSent: number;
  lastReminderAt: string | null;
}

export interface ReminderResult {
  sentTo: string;
  /** Vrai si le courriel a seulement été journalisé (SMTP absent ou CONTRACT_EMAIL_DRY_RUN). */
  dryRun: boolean;
  situation: CollectionItem;
}

export type ResumeResult = CollectionItem & { routeRestored: { Id: number; Name: string } | null };

/** Rappels de paiement automatiques (Paramètres › Rappels), désactivés par défaut. */
export interface PaymentReminderSettings {
  enabled: boolean;
  firstDelayDays: number;
  repeatEveryDays: number;
  maxReminders: number;
}

export interface PaymentReminderSettingsResponse {
  values: PaymentReminderSettings;
  defaults: PaymentReminderSettings;
  updatedAt: string | null;
}
