import { inject, Injectable } from "@angular/core";
import { ApiService } from "../api.service";
import { ChangeHistoryEntry } from "../models/history.model";

@Injectable({
  providedIn: "root"
})
export class HistoryService {
  private readonly api = inject(ApiService);

  /** Historique d'un contrat (ou d'une facture), le plus récent d'abord. */
  getHistory(filter: { contractId?: number; invoiceId?: number }): Promise<ChangeHistoryEntry[]> {
    const params = filter.contractId ? `contractId=${filter.contractId}` : `invoiceId=${filter.invoiceId}`;
    return this.api.get<ChangeHistoryEntry[]>(`history?${params}`);
  }
}
