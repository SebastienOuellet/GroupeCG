import { Component, computed, inject, OnInit, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Router, RouterLink } from "@angular/router";
import { CollectionItem } from "../../../core/models/collection.model";
import { formatMoney } from "../../../core/models/billing";
import { CollectionService } from "../../../core/services/collection.service";
import { ConfirmDialogService } from "../../../core/services/confirm-dialog.service";

type CollectionFilter = "all" | "overdue" | "suspended";

/**
 * Impayés : contrats dont un paiement est en souffrance (versement ou
 * paiement unique échu), et contrats au service suspendu. Rappel par
 * courriel ici ; suspension et reprise sur la fiche du contrat.
 */
@Component({
  selector: "app-collection-list",
  imports: [FormsModule, RouterLink],
  templateUrl: "./collection-list.html",
  styles: `
    .collection-totals { display: flex; flex-wrap: wrap; gap: 0.75rem 2rem; margin-bottom: 1rem; }
    .collection-totals div { display: flex; flex-direction: column; }
    .collection-totals span { font-size: 0.8125rem; color: #7a8591; }
    .collection-totals strong { font-size: 1.25rem; }
    .late { color: #a35200; font-weight: 600; }
    .badges { display: flex; flex-wrap: wrap; gap: 0.25rem; }
  `
})
export class CollectionList implements OnInit {
  private readonly collectionService = inject(CollectionService);
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly router = inject(Router);

  readonly items = signal<CollectionItem[]>([]);
  readonly loading = signal(true);
  readonly busyId = signal<number | null>(null);
  readonly error = signal<string | null>(null);
  readonly info = signal<string | null>(null);
  readonly filter = signal<CollectionFilter>("all");
  readonly formatMoney = formatMoney;

  readonly filtered = computed(() => {
    const filter = this.filter();
    return this.items().filter((item) => filter === "all" || (filter === "overdue" ? item.overdue : item.suspended));
  });
  readonly overdueCount = computed(() => this.items().filter((item) => item.overdue).length);
  readonly suspendedCount = computed(() => this.items().filter((item) => item.suspended).length);
  readonly totalDue = computed(() => this.items().reduce((sum, item) => sum + Number(item.amountDue), 0));

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    try {
      this.items.set(await this.collectionService.getList());
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.loading.set(false);
    }
  }

  clientLabel(item: CollectionItem): string {
    const client = item.Contract.Client;
    if (!client) return "—";
    return client.CompanyName || [client.FirstName, client.LastName].filter(Boolean).join(" ") || "—";
  }

  addressLabel(item: CollectionItem): string {
    const address = item.Contract.ServiceAddress;
    return address ? `${address.CivicNumber} ${address.Street}` : "—";
  }

  open(item: CollectionItem): void {
    void this.router.navigate(["/contrats", item.Contract.Id]);
  }

  async sendReminder(item: CollectionItem, event: Event): Promise<void> {
    event.stopPropagation();
    const ok = await this.confirmDialog.ask({
      title: "Rappel de paiement",
      message: `Envoyer un rappel de paiement de ${formatMoney(item.amountDue)} à ${item.Contract.Client?.Email} (contrat ${item.Contract.Reference}) ?`,
      confirmLabel: "Envoyer"
    });
    if (!ok) return;
    this.busyId.set(item.Contract.Id);
    this.error.set(null);
    try {
      const result = await this.collectionService.sendReminder(item.Contract.Id);
      this.items.update((items) => items.map((row) => (row.Contract.Id === item.Contract.Id ? result.situation : row)));
      this.info.set(
        result.dryRun
          ? `Rappel préparé pour ${result.sentTo}, mais le courriel n'est pas parti (envoi désactivé sur le serveur).`
          : `Rappel de paiement envoyé à ${result.sentTo}.`
      );
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busyId.set(null);
    }
  }
}
