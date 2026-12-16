import { Component, computed, inject, OnInit, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Router, RouterLink } from "@angular/router";
import { InvoiceService } from "../../../core/services/invoice.service";
import { ReceivableInstallment } from "../../../core/models/invoice.model";
import { formatMoney } from "../../../core/models/billing";
import { formatShortDate } from "../../../core/utils/installments";

type FollowupFilter = "late" | "soon" | "upcoming" | "all";

/** « Bientôt » : échéances des N prochains jours. */
const SOON_DAYS = 30;

/**
 * Suivi des versements : ce qui est en retard et ce qui s'en vient, contrats
 * et factures de service confondus, pour relancer rapidement. Un paiement
 * sans versement compte pour une ligne (paiement unique).
 */
@Component({
  selector: "app-installments-followup",
  imports: [FormsModule, RouterLink],
  templateUrl: "./installments-followup.html",
  styles: `
    .followup-totals { display: flex; flex-wrap: wrap; gap: 0.75rem 2rem; margin-bottom: 1rem; }
    .followup-totals button { display: flex; flex-direction: column; align-items: flex-start; padding: 0.5rem 0.75rem; border: 1px solid #e3e6ea; border-radius: 8px; background: #fff; cursor: pointer; min-width: 9rem; }
    .followup-totals button.active { border-color: var(--color-primary); box-shadow: inset 0 0 0 1px var(--color-primary); }
    .followup-totals span { font-size: 0.8125rem; color: #7a8591; }
    .followup-totals strong { font-size: 1.125rem; }
    .followup-totals .late strong { color: #a35200; }
    .late-text { color: #a35200; font-weight: 600; }
    .contact { font-size: 0.8125rem; color: #5a646e; }
    .contact a { color: inherit; }
  `
})
export class InstallmentsFollowup implements OnInit {
  private readonly invoiceService = inject(InvoiceService);
  private readonly router = inject(Router);

  readonly rows = signal<ReceivableInstallment[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly filter = signal<FollowupFilter>("late");
  readonly formatMoney = formatMoney;
  readonly formatDate = formatShortDate;
  readonly soonDays = SOON_DAYS;

  private readonly groups = computed(() => {
    const rows = this.rows();
    return {
      late: rows.filter((row) => row.late),
      soon: rows.filter((row) => !row.late && row.daysUntil <= SOON_DAYS),
      upcoming: rows.filter((row) => !row.late),
      all: rows
    };
  });
  readonly filtered = computed(() => {
    const rows = this.groups()[this.filter()];
    // En retard : les plus anciens d'abord ; sinon par date
    return this.filter() === "late" ? [...rows].sort((a, b) => b.daysLate - a.daysLate) : rows;
  });
  readonly totals = computed(() => {
    const sum = (rows: ReceivableInstallment[]) => rows.reduce((total, row) => total + Number(row.Amount), 0);
    const groups = this.groups();
    return {
      late: { count: groups.late.length, amount: sum(groups.late) },
      soon: { count: groups.soon.length, amount: sum(groups.soon) },
      upcoming: { count: groups.upcoming.length, amount: sum(groups.upcoming) }
    };
  });

  async ngOnInit(): Promise<void> {
    try {
      const rows = await this.invoiceService.getReceivableInstallments();
      this.rows.set(rows);
      // Rien en retard : on ouvre directement sur ce qui s'en vient
      if (!rows.some((row) => row.late)) this.filter.set("soon");
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.loading.set(false);
    }
  }

  clientLabel(row: ReceivableInstallment): string {
    const client = row.Client;
    if (!client) return "—";
    return client.CompanyName || [client.FirstName, client.LastName].filter(Boolean).join(" ") || `#${client.ClientNumber}`;
  }

  /** Part du versement, ou « Paiement unique ». */
  kindLabel(row: ReceivableInstallment): string {
    return row.InstallmentCount === 0 ? "Paiement unique" : `Versement (${String(Number(row.Percent)).replace(".", ",")} %)`;
  }

  /** Contrat → fiche contrat (versements et impayé) ; facture de service → fiche facture. */
  open(row: ReceivableInstallment): void {
    void this.router.navigate(row.Contract ? ["/contrats", row.Contract.Id] : ["/factures", row.Invoice.Id]);
  }
}
