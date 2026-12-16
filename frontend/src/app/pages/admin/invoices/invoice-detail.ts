import { Component, computed, inject, OnInit, signal, viewChild } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ActivatedRoute, RouterLink } from "@angular/router";
import { InvoiceService } from "../../../core/services/invoice.service";
import { ContractService } from "../../../core/services/contract.service";
import { ContractItem } from "../../../core/models/domain.model";
import { Invoice, INVOICE_STATUS_LABELS, INVOICE_TYPE_LABELS, ISSUED_STATUSES } from "../../../core/models/invoice.model";
import { formatMoney, withoutBlankItems } from "../../../core/models/billing";
import { ContractItemsEditor } from "../../../shared/contract-items-editor/contract-items-editor";
import { ConfirmDialogService } from "../../../core/services/confirm-dialog.service";
import { SettingService } from "../../../core/services/setting.service";
import { TaxNumbers } from "../../../core/models/setting.model";
import { ChangeHistory } from "../../../shared/change-history/change-history";
import { ContractInstallments } from "../contracts/contract-installments/contract-installments";

@Component({
  selector: "app-invoice-detail",
  imports: [FormsModule, RouterLink, ContractItemsEditor, ChangeHistory, ContractInstallments],
  templateUrl: "./invoice-detail.html",
  styleUrl: "./invoice-detail.scss"
})
export class InvoiceDetail implements OnInit {
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly route = inject(ActivatedRoute);
  private readonly invoiceService = inject(InvoiceService);
  private readonly contractService = inject(ContractService);
  private readonly settingService = inject(SettingService);
  private readonly history = viewChild(ChangeHistory);

  readonly invoice = signal<Invoice | null>(null);
  readonly items = signal<ContractItem[]>([]);
  readonly itemSuggestions = signal<string[]>([]);
  readonly error = signal<string | null>(null);
  readonly info = signal<string | null>(null);
  readonly saving = signal(false);
  /** Numéros de TPS/TVQ de l'entreprise (Paramètres › Taxes), affichés à côté des montants de taxes. */
  readonly taxNumbers = signal<TaxNumbers | null>(null);

  /**
   * Lignes modifiables ici : factures de service non payées ni annulées, même
   * envoyées (même numéro). Celles d'un contrat se modifient depuis le contrat.
   */
  readonly editableLines = computed(() => {
    const invoice = this.invoice();
    return invoice?.Type === "service" && (invoice.Status === "draft" || ISSUED_STATUSES.includes(invoice.Status));
  });

  /** Facture de service en versements : l'échéance suit le prochain versement non payé (pas de saisie). */
  readonly hasInstallments = computed(() => (this.invoice()?.Installments?.length ?? 0) > 0);

  readonly statusLabels = INVOICE_STATUS_LABELS;
  readonly typeLabels = INVOICE_TYPE_LABELS;
  readonly formatMoney = formatMoney;

  dueDate = "";
  notes = "";

  private invoiceId!: number;

  async ngOnInit(): Promise<void> {
    this.invoiceId = Number(this.route.snapshot.paramMap.get("id"));
    // Secondaire : la facture s'affiche même si les numéros ne se chargent pas.
    this.settingService.getTaxNumbers().then((response) => this.taxNumbers.set(response.values), () => undefined);
    try {
      const [invoice, suggestions] = await Promise.all([
        this.invoiceService.getInvoice(this.invoiceId),
        this.contractService.getItemSuggestions()
      ]);
      this.itemSuggestions.set(suggestions);
      this.apply(invoice);
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  private apply(invoice: Invoice): void {
    this.invoice.set(invoice);
    this.items.set((invoice.Lines ?? []).map((line) => ({
      Description: line.Description,
      Quantity: Number(line.Quantity),
      UnitPrice: Number(line.UnitPrice)
    })));
    this.dueDate = invoice.DueDate ?? "";
    this.notes = invoice.Notes ?? "";
  }

  clientLabel(invoice: Invoice): string {
    const client = invoice.Client;
    if (!client) return "—";
    const person = [client.FirstName, client.LastName].filter(Boolean).join(" ");
    return `#${client.ClientNumber} — ${client.CompanyName || person}`;
  }

  isIssued(invoice: Invoice): boolean {
    return ISSUED_STATUSES.includes(invoice.Status);
  }

  private async run(action: () => Promise<unknown>, message: string): Promise<void> {
    this.saving.set(true);
    this.error.set(null);
    this.info.set(null);
    try {
      await action();
      this.apply(await this.invoiceService.getInvoice(this.invoiceId));
      void this.history()?.reload();
      this.info.set(message);
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.saving.set(false);
    }
  }

  saveDraft(): Promise<void> {
    return this.run(
      () => this.invoiceService.updateInvoice(this.invoiceId, {
        items: this.editableLines() ? withoutBlankItems(this.items()) : undefined,
        dueDate: this.hasInstallments() ? undefined : this.dueDate || null,
        notes: this.notes || null
      }),
      "Facture enregistrée."
    );
  }

  /** Facture de service déjà envoyée : lignes, échéance et notes corrigées sous le même numéro. */
  saveIssued(): Promise<void> {
    return this.run(
      () => this.invoiceService.updateInvoice(this.invoiceId, {
        items: withoutBlankItems(this.items()),
        dueDate: this.hasInstallments() ? undefined : this.dueDate || null,
        notes: this.notes || null
      }),
      "Facture modifiée (même numéro). Elle avait déjà été envoyée : remettez-en une copie à jour au client."
    );
  }

  /** Versements modifiés ou reçus : la facture (statut, échéance) est rechargée, les lignes en cours de saisie sont gardées. */
  onInstallmentsChanged({ invoice, message }: { invoice: Invoice; message: string }): void {
    const items = this.items();
    const notes = this.notes;
    this.apply(invoice);
    this.items.set(items);
    this.notes = notes;
    this.error.set(null);
    this.info.set(invoice.Status === "paid" ? `${message} La facture est entièrement payée.` : message);
    void this.history()?.reload();
  }

  onInstallmentsFailed(message: string): void {
    this.info.set(null);
    this.error.set(message);
  }

  saveNotes(): Promise<void> {
    return this.run(() => this.invoiceService.updateInvoice(this.invoiceId, { notes: this.notes || null }), "Notes enregistrées.");
  }

  markSent(): Promise<void> {
    return this.run(
      () => this.invoiceService.markSent(this.invoiceId, this.hasInstallments() ? undefined : this.dueDate || undefined),
      "Facture marquée envoyée. Elle reste modifiable tant qu'elle n'est pas payée."
    );
  }

  async markPaid(invoice: Invoice): Promise<void> {
    if (!(await this.confirmDialog.ask({ message: `Marquer la facture ${invoice.InvoiceNumber} comme payée (${formatMoney(invoice.Amount)}) ?`, confirmLabel: "Marquer payée" }))) return;
    return this.run(() => this.invoiceService.markPaid(this.invoiceId), "Facture payée.");
  }

  async cancel(invoice: Invoice): Promise<void> {
    if (!(await this.confirmDialog.ask({ message: `Annuler la facture ${invoice.InvoiceNumber} ? Elle restera dans l'historique avec le statut « Annulée ».`, confirmLabel: "Annuler la facture", cancelLabel: "Retour", danger: true }))) return;
    return this.run(() => this.invoiceService.cancelInvoice(this.invoiceId), "Facture annulée.");
  }
}
