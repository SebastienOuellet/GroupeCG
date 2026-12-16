import { Component, effect, inject, input, signal } from "@angular/core";
import { HistoryService } from "../../core/services/history.service";
import { ChangeHistoryEntry, HISTORY_ACTION_LABELS } from "../../core/models/history.model";

const DATE_TIME = new Intl.DateTimeFormat("fr-CA", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Toronto" });

/**
 * Historique des modifications (qui, quand, quoi avant/après, motif) d'un
 * contrat ou d'une facture. `reload()` après chaque action de la page.
 */
@Component({
  selector: "app-change-history",
  templateUrl: "./change-history.html",
  styleUrl: "./change-history.scss"
})
export class ChangeHistory {
  private readonly historyService = inject(HistoryService);

  readonly contractId = input<number | null>(null);
  readonly invoiceId = input<number | null>(null);

  readonly entries = signal<ChangeHistoryEntry[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

  constructor() {
    effect(() => {
      if (this.contractId() || this.invoiceId()) void this.reload();
    });
  }

  async reload(): Promise<void> {
    const contractId = this.contractId() ?? undefined;
    const invoiceId = this.invoiceId() ?? undefined;
    if (!contractId && !invoiceId) return;
    try {
      this.entries.set(await this.historyService.getHistory(contractId ? { contractId } : { invoiceId }));
      this.error.set(null);
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.loading.set(false);
    }
  }

  actionLabel(action: string): string {
    return HISTORY_ACTION_LABELS[action] ?? action;
  }

  formatDate(value: string): string {
    return DATE_TIME.format(new Date(value));
  }
}
