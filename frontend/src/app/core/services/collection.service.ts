import { inject, Injectable } from "@angular/core";
import { ApiService } from "../api.service";
import { CollectionItem, ReminderResult, ResumeResult } from "../models/collection.model";

/** Impayés : contrats en souffrance, rappels de paiement, suspension du service. */
@Injectable({
  providedIn: "root"
})
export class CollectionService {
  private readonly api = inject(ApiService);

  /** Contrats en souffrance ou suspendus, les plus en retard en premier. */
  getList(): Promise<CollectionItem[]> {
    return this.api.get<CollectionItem[]>("collection");
  }

  getForContract(contractId: number): Promise<CollectionItem> {
    return this.api.get<CollectionItem>(`collection/contract/${contractId}`);
  }

  sendReminder(contractId: number): Promise<ReminderResult> {
    return this.api.post<ReminderResult>(`collection/contract/${contractId}/reminder`, {});
  }

  suspend(contractId: number, reason: string, removeFromRoute: boolean): Promise<CollectionItem> {
    return this.api.post<CollectionItem>(`collection/contract/${contractId}/suspend`, { reason, removeFromRoute });
  }

  resume(contractId: number): Promise<ResumeResult> {
    return this.api.post<ResumeResult>(`collection/contract/${contractId}/resume`, {});
  }
}
