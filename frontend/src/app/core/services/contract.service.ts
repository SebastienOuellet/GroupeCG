import { inject, Injectable } from "@angular/core";
import { ApiService } from "../api.service";
import { Invoice } from "../models/invoice.model";
import { Contract, ContractUpdate, RolloverResult } from "../models/domain.model";
import { CancellationReasonCode } from "../models/history.model";

export interface ContractSendResult {
  sentTo: string;
  /** Vrai si SMTP n'est pas configuré ou CONTRACT_EMAIL_DRY_RUN=true : le courriel a seulement été journalisé. */
  dryRun: boolean;
  invoice: Invoice;
}

export interface ContractFilters {
  seasonYear?: number;
  status?: string;
  routeId?: number;
  clientId?: number;
}

@Injectable({
  providedIn: "root"
})
export class ContractService {
  private readonly api = inject(ApiService);

  getContracts(filters: ContractFilters = {}): Promise<Contract[]> {
    const params = Object.entries(filters)
      .filter(([, value]) => value !== undefined && value !== null && value !== "")
      .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
      .join("&");
    return this.api.get<Contract[]>(`contract${params ? "?" + params : ""}`);
  }

  getContract(id: number): Promise<Contract> {
    return this.api.get<Contract>(`contract/${id}`);
  }

  createContract(contract: ContractUpdate): Promise<Contract> {
    return this.api.post<Contract>("contract", contract);
  }

  /** Descriptions de lignes déjà utilisées (autocomplétion). */
  getItemSuggestions(): Promise<string[]> {
    return this.api.get<string[]>("contract/item-suggestions");
  }

  updateContract(id: number, contract: ContractUpdate): Promise<Contract> {
    return this.api.put<Contract>(`contract/${id}`, contract);
  }

  /**
   * Annule le contrat ; son paiement non payé (brouillon ou envoyé) est annulé aussi.
   * Motif obligatoire ; `reason` (précisions) obligatoire pour « Autre ».
   */
  cancelContract(id: number, reasonCode: CancellationReasonCode, reason: string): Promise<Contract> {
    return this.api.post<Contract>(`contract/${id}/cancel`, { reasonCode, reason });
  }

  /** Suppression définitive : seulement si rien n'a été envoyé au client ni passé en tournée. */
  deleteContract(id: number): Promise<{ deleted: boolean; reference: string }> {
    return this.api.delete<{ deleted: boolean; reference: string }>(`contract/${id}`);
  }

  /** PDF du contrat. `dueDate` : échéance à afficher tant que le contrat n'est pas envoyé. */
  getDocument(id: number, dueDate?: string): Promise<Blob> {
    return this.api.getBlob(`contract/${id}/document`, { params: dueDate ? { dueDate } : {} });
  }

  /** Envoie le contrat PDF au client par courriel et le marque envoyé. */
  sendToClient(id: number, dueDate?: string): Promise<ContractSendResult> {
    return this.api.post<ContractSendResult>(`contract/${id}/send`, { dueDate });
  }

  /** Versement reçu : son montant est figé ; le dernier rend le contrat payé. */
  payInstallment(contractId: number, installmentId: number): Promise<Contract> {
    return this.api.post<Contract>(`contract/${contractId}/installments/${installmentId}/paid`, {});
  }

  /** Annule un versement marqué payé par erreur. */
  unpayInstallment(contractId: number, installmentId: number): Promise<Contract> {
    return this.api.delete<Contract>(`contract/${contractId}/installments/${installmentId}/paid`);
  }

  rolloverSeason(fromSeasonYear: number): Promise<RolloverResult> {
    return this.api.post<RolloverResult>("contract/rollover", { fromSeasonYear });
  }
}
