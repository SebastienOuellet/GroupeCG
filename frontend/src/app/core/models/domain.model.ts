import { DrivewaySurface } from "./driveway-surface";
import { DrivewaySize } from "./driveway-size";
import { Suppressions } from "./consent";
import { LocationSource, NamedLocation } from "./location.model";
import type { InvoiceStatus } from "./invoice.model";

export interface Client {
  Id: number;
  ClientNumber: number;
  FirstName: string | null;
  LastName: string | null;
  CompanyName: string | null;
  Email: string | null;
  Phone: string | null;
  SmsConsent: boolean;
  EmailConsent: boolean;
  VoiceConsent: boolean;
  Notes: string | null;
  IsActive: boolean;
  /** Liste des clients : nombre de contrats actifs et saison la plus récente parmi eux. */
  ActiveContractCount?: number;
  ActiveContractSeason?: number | null;
  /** Désinscriptions SMS/courriel (fiche client). */
  Suppressions?: Suppressions;
  ServiceAddresses?: ServiceAddress[];
  Contracts?: Contract[];
}

export interface ServiceAddress {
  Id: number;
  ClientId: number;
  CivicNumber: string;
  Street: string;
  City: string;
  PostalCode: string;
  /** Identifiant Google du lieu (permanent) ; sert à rafraîchir les coordonnées. */
  PlaceId?: string | null;
  /** DECIMAL côté PostgreSQL : Sequelize le renvoie en chaîne. */
  Latitude: number | string | null;
  Longitude: number | string | null;
  /** Géré par le serveur ; envoyer "manual_pin" pour un pin corrigé, "google_places" pour un rafraîchissement. */
  LocationSource?: LocationSource | null;
  LocationUpdatedAt?: string | null;
  DrivewaySurface: DrivewaySurface | null;
  /** Taille de l'entrée : multiplie la durée de déneigement estimée. null = simple. */
  DrivewaySize?: DrivewaySize | null;
  Notes: string | null;
  IsActive: boolean;
  Tenants?: Tenant[];
  Contracts?: Contract[];
}

export interface RouteModel {
  Id: number;
  Name: string;
  Description: string | null;
  OperatorUserId: number | null;
  SortOrder: number;
  IsActive: boolean;
  Operator?: { Id: number; Name: string | null; Email: string } | null;
  /** Tracteur proposé au démarrage d'une tournée (Paramètres › Véhicules). */
  DefaultVehicleId?: number | null;
  DefaultVehicle?: { Id: number; Name: string; IsActive: boolean } | null;
  /** Point d'attache du véhicule (départ et retour). null = dépôt (Paramètres › Routes). */
  BaseLocation?: NamedLocation | null;
  SequenceSource?: RouteSequenceSource | null;
  SequenceUpdatedAt?: string | null;
  SequenceUpdatedBy?: { Id: number; Name: string | null; Email: string } | null;
  /** Liste des routes : contrats actifs/brouillons pas encore placés dans l'ordre. */
  UnplacedCount?: number;
}

export type RouteSequenceSource = "manual" | "optimized";

export type ContractStatus = "draft" | "active" | "completed" | "cancelled";

export interface ContractItem {
  Id?: number;
  Description: string;
  /** DECIMAL : chaîne quand elle vient de l'API, nombre quand saisie dans le formulaire. */
  Quantity: number | string;
  UnitPrice: number | string | null;
}

/** Que faire de la facture en cours quand les lignes du contrat changent. */
export type ContractInvoiceAction = "none" | "update" | "replace";

export interface InvoiceSync {
  action: "unchanged" | "updated" | "replaced" | "created" | "cancelled" | "paid";
  invoiceNumber: string | null;
}

export interface Contract {
  Id: number;
  Reference: string;
  ContractNumber: number;
  ClientId: number;
  ServiceAddressId: number;
  RouteId: number | null;
  /** Position dans la route (1, 2, 3…) ; null = pas encore placé. Modifiable seulement via la page de la route. */
  RouteSequence?: number | null;
  SeasonStartYear: number;
  StartDate: string;
  EndDate: string;
  /** Sous-total avant taxes (somme des lignes). */
  Price: string;
  Status: ContractStatus;
  RenewedFromContractId: number | null;
  RenewalNoticeSentAt: string | null;
  Notes: string | null;
  /** Motif d'annulation (code CANCELLATION_REASONS) et précisions ; null si le contrat n'est pas annulé. */
  CancellationReasonCode?: string | null;
  CancellationReason?: string | null;
  CancelledAt?: string | null;
  CancelledByUserId?: number | null;
  /** Service suspendu (impayé) : l'adresse est sautée pendant les tournées. Modifié seulement par les Impayés. */
  ServiceSuspendedAt?: string | null;
  ServiceSuspendedReason?: string | null;
  /** Route d'où l'adresse a été retirée à la suspension (remise à la reprise). */
  SuspendedFromRouteId?: number | null;
  Client?: Client;
  ServiceAddress?: ServiceAddress;
  Route?: RouteModel | null;
  Items?: ContractItem[];
  /** Versements (fiche contrat) ; liste vide = paiement unique. */
  Installments?: ContractInstallment[];
  /** Paiements non annulés (liste des contrats seulement). */
  Invoices?: { Id: number; Status: InvoiceStatus; Amount: string; InvoiceNumber: string; IssuedAt: string | null; PaidAt: string | null }[];
  /** Présent dans la réponse d'une modification. */
  InvoiceSync?: InvoiceSync;
}

/**
 * Versement : une part (%) du montant à payer, due à une date.
 * Amount = montant reçu si payé, sinon sa part de ce qui reste à payer (calculé par le serveur).
 */
export interface ContractInstallment {
  Id: number;
  DueDate: string;
  Percent: string;
  PaidAt: string | null;
  PaidAmount: string | null;
  Amount: string;
}

/** Versement envoyé au serveur : Id pour un versement existant (obligatoire pour un versement payé). */
export interface ContractInstallmentDraft {
  Id?: number | null;
  DueDate: string;
  Percent: number;
}

export type ContractUpdate = Partial<Omit<Contract, "Items" | "Installments">> & {
  Items?: ContractItem[];
  Installments?: ContractInstallmentDraft[];
  invoiceAction?: ContractInvoiceAction;
};

export interface Tenant {
  Id: number;
  ServiceAddressId: number;
  FirstName: string | null;
  LastName: string | null;
  Phone: string | null;
  Email: string | null;
  SmsConsent: boolean;
  EmailConsent: boolean;
  VoiceConsent: boolean;
  ConsentSource: string;
  IsActive: boolean;
  /** Désinscriptions SMS/courriel : canal verrouillé à l'écran. */
  Suppressions?: Suppressions;
}

export interface RolloverResult {
  targetYear: number;
  createdCount: number;
  skipped: { reference: string; reason: string }[];
  created: Contract[];
}
