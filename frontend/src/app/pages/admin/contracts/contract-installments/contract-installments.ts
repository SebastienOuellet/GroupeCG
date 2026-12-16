import { Component, computed, inject, input, output, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Contract, ContractInstallment } from "../../../../core/models/domain.model";
import { Invoice } from "../../../../core/models/invoice.model";
import { formatMoney } from "../../../../core/models/billing";
import { ContractService } from "../../../../core/services/contract.service";
import { InvoiceService } from "../../../../core/services/invoice.service";
import { SettingService } from "../../../../core/services/setting.service";
import { ConfirmDialogService } from "../../../../core/services/confirm-dialog.service";
import { evenPercents, formatPercent, formatShortDate, MAX_INSTALLMENTS, percentTotal, scheduleDate } from "../../../../core/utils/installments";

/** Ligne en cours de saisie. Un versement payé reste affiché mais ne se modifie pas. */
interface InstallmentRow {
  Id: number | null;
  DueDate: string;
  Percent: number;
  PaidAt: string | null;
}

/** Date du jour au Québec (comme le serveur), pour l'affichage « en retard ». */
const todayLocal = (): string => new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto" });

/**
 * Versements d'un contrat (section Paiement de la fiche) : calendrier copié
 * des Paramètres à la création, modifiable ici ; chaque versement se marque
 * reçu. Le dernier reçu rend le contrat payé.
 *
 * Sans `contract`, le composant gère les versements d'une facture de service
 * (`invoice`, fiche facture) et émet `invoiceChanged`.
 */
@Component({
  selector: "app-contract-installments",
  imports: [FormsModule],
  templateUrl: "./contract-installments.html",
  styleUrl: "./contract-installments.scss"
})
export class ContractInstallments {
  private readonly contractService = inject(ContractService);
  private readonly invoiceService = inject(InvoiceService);
  private readonly settingService = inject(SettingService);
  private readonly confirmDialog = inject(ConfirmDialogService);

  /** Contrat (fiche contrat) ; null = versements de la facture de service `invoice`. */
  readonly contract = input<Contract | null>(null);
  /** Paiement en cours du contrat (null : pas encore établi). */
  readonly invoice = input<Invoice | null>(null);
  readonly disabled = input(false);

  /**
   * Contrat à jour après une modification, avec le message à afficher.
   * `resendable` : le calendrier imprimé sur le contrat a changé (le parent
   * propose de renvoyer un contrat déjà envoyé) ; faux pour un versement reçu.
   */
  readonly changed = output<{ contract: Contract; message: string; resendable?: boolean }>();
  readonly failed = output<string>();
  /** Mode facture de service : facture à jour après une modification. */
  readonly invoiceChanged = output<{ invoice: Invoice; message: string }>();

  readonly editing = signal(false);
  readonly busy = signal(false);
  readonly rows = signal<InstallmentRow[]>([]);

  readonly installments = computed<ContractInstallment[]>(() => {
    const contract = this.contract();
    return (contract ? contract.Installments : this.invoice()?.Installments) ?? [];
  });
  /** « ce contrat » / « cette facture » dans les messages. */
  readonly ownerLabel = computed(() => (this.contract() ? "ce contrat" : "cette facture"));
  readonly hasPaid = computed(() => this.installments().some((row) => !!row.PaidAt));
  /** Calendrier modifiable tant que le contrat n'est ni payé ni annulé. */
  readonly canEdit = computed(() => this.contract()?.Status !== "cancelled" && this.invoice()?.Status !== "paid" && this.invoice()?.Status !== "cancelled");
  /** Versements à marquer reçus : il faut un montant établi, non payé. */
  readonly canPay = computed(() => {
    const status = this.invoice()?.Status;
    return !!status && status !== "paid" && status !== "cancelled";
  });
  readonly total = computed(() => percentTotal(this.rows().map((row) => row.Percent)));
  readonly totalOk = computed(() => this.rows().length === 0 || this.total() === 100);
  readonly maxRows = MAX_INSTALLMENTS;

  readonly formatMoney = formatMoney;
  readonly formatPercent = formatPercent;
  readonly formatDate = formatShortDate;

  isLate(row: ContractInstallment): boolean {
    return !row.PaidAt && row.DueDate < todayLocal();
  }

  /** Ouvre l'éditeur ; sans versement, part du calendrier par défaut des Paramètres. */
  async startEdit(): Promise<void> {
    let rows: InstallmentRow[] = this.installments().map((row) => ({
      Id: row.Id,
      DueDate: row.DueDate,
      Percent: Number(row.Percent),
      PaidAt: row.PaidAt
    }));
    const contract = this.contract();
    if (rows.length === 0 && contract) {
      try {
        const { values } = await this.settingService.getPaymentSchedule();
        const season = contract.SeasonStartYear;
        rows = values.map((row) => ({ Id: null, DueDate: scheduleDate(row.month, row.day, season), Percent: row.percent, PaidAt: null }));
      } catch {
        rows = [];
      }
    }
    if (rows.length === 0 && !contract) {
      // Facture de service : 2 versements, à l'échéance actuelle (sinon aujourd'hui) puis un mois plus tard
      const first = this.invoice()?.DueDate || todayLocal();
      rows = evenPercents(2).map((percent, i) => ({ Id: null, DueDate: i === 0 ? first : this.addMonth(first), Percent: percent, PaidAt: null }));
    }
    if (rows.length < 2 && contract) {
      rows = evenPercents(2).map((percent) => ({ Id: null, DueDate: "", Percent: percent, PaidAt: null }));
    }
    this.rows.set(rows);
    this.editing.set(true);
  }

  cancelEdit(): void {
    this.editing.set(false);
  }

  addRow(): void {
    const last = this.rows().at(-1)?.DueDate;
    const next = last ? this.addMonth(last) : "";
    this.rows.update((rows) => [...rows, { Id: null, DueDate: next, Percent: 0, PaidAt: null }]);
  }

  removeRow(index: number): void {
    this.rows.update((rows) => rows.filter((_, i) => i !== index));
  }

  /** Répartit le reste (100 % − versements payés) en parts égales entre les versements non payés. */
  splitEvenly(): void {
    const rows = this.rows();
    const paidTotal = percentTotal(rows.filter((row) => row.PaidAt).map((row) => row.Percent));
    const unpaid = rows.filter((row) => !row.PaidAt);
    const parts = evenPercents(unpaid.length).map((part) => Math.round(part * (100 - paidTotal)) / 100);
    if (parts.length > 0) {
      const drift = Math.round((100 - paidTotal - percentTotal(parts)) * 100) / 100;
      parts[parts.length - 1] = Math.round((parts[parts.length - 1] + drift) * 100) / 100;
    }
    let index = 0;
    this.rows.set(rows.map((row) => (row.PaidAt ? row : { ...row, Percent: parts[index++] })));
  }

  /** Revenir au paiement unique : retire tous les versements (aucun ne doit être payé). */
  async singlePayment(): Promise<void> {
    const confirmed = await this.confirmDialog.ask({
      message: `Retirer les versements ? ${this.contract() ? "Le contrat" : "La facture"} se paiera en un seul montant, à l'échéance du paiement.`,
      confirmLabel: "Paiement unique"
    });
    if (!confirmed) return;
    this.rows.set([]);
    await this.save();
  }

  async save(): Promise<void> {
    if (this.rows().some((row) => !row.DueDate)) {
      this.failed.emit("Chaque versement doit avoir une date.");
      return;
    }
    if (!this.totalOk()) {
      this.failed.emit(`La somme des versements doit faire 100 % (actuellement ${formatPercent(this.total())}).`);
      return;
    }
    const rows = this.rows().map((row) => ({ Id: row.Id, DueDate: row.DueDate, Percent: Number(row.Percent) }));
    const contract = this.contract();
    const saved = await this.run(
      () => (contract
        ? this.contractService.updateContract(contract.Id, { Installments: rows })
        : this.invoiceService.updateInvoice(this.invoice()!.Id, { installments: rows })),
      this.rows().length === 0 ? "Versements retirés : paiement unique." : "Versements enregistrés.",
      true
    );
    if (saved) this.editing.set(false);
  }

  async pay(row: ContractInstallment): Promise<void> {
    const confirmed = await this.confirmDialog.ask({
      message: `Marquer reçu le versement du ${formatShortDate(row.DueDate)} (${formatMoney(row.Amount)}) ?`,
      confirmLabel: "Versement reçu"
    });
    if (!confirmed) return;
    const contract = this.contract();
    await this.run(
      () => (contract ? this.contractService.payInstallment(contract.Id, row.Id) : this.invoiceService.payInstallment(this.invoice()!.Id, row.Id)),
      `Versement du ${formatShortDate(row.DueDate)} reçu.`
    );
  }

  async unpay(row: ContractInstallment): Promise<void> {
    const confirmed = await this.confirmDialog.ask({
      message: `Annuler la réception du versement du ${formatShortDate(row.DueDate)} (${formatMoney(row.Amount)}) ? Il redeviendra à payer.`,
      confirmLabel: "Annuler la réception",
      cancelLabel: "Retour"
    });
    if (!confirmed) return;
    const contract = this.contract();
    await this.run(
      () => (contract ? this.contractService.unpayInstallment(contract.Id, row.Id) : this.invoiceService.unpayInstallment(this.invoice()!.Id, row.Id)),
      `Versement du ${formatShortDate(row.DueDate)} remis à payer.`
    );
  }

  private async run(action: () => Promise<Contract | Invoice>, message: string, resendable = false): Promise<boolean> {
    this.busy.set(true);
    try {
      const result = await action();
      if (this.contract()) this.changed.emit({ contract: result as Contract, message, resendable });
      else this.invoiceChanged.emit({ invoice: result as Invoice, message });
      return true;
    } catch (e) {
      this.failed.emit((e as Error).message);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  private addMonth(date: string): string {
    const [year, month, day] = date.split("-").map(Number);
    const next = new Date(Date.UTC(year, month, Math.min(day, 28)));
    return next.toISOString().slice(0, 10);
  }
}
