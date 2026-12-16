import { Component, computed, ElementRef, inject, OnInit, signal, viewChild } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ActivatedRoute, Router, RouterLink } from "@angular/router";
import { ContractService } from "../../../core/services/contract.service";
import { RouteService } from "../../../core/services/route.service";
import { InvoiceService } from "../../../core/services/invoice.service";
import { Contract, ContractInvoiceAction, ContractItem, RouteModel } from "../../../core/models/domain.model";
import { CONTRACT_PAYMENT_LABELS, Invoice, ISSUED_STATUSES } from "../../../core/models/invoice.model";
import { computeTotals, formatMoney, withoutBlankItems } from "../../../core/models/billing";
import { ContractItemsEditor } from "../../../shared/contract-items-editor/contract-items-editor";
import { PdfDialog } from "../../../shared/pdf-dialog/pdf-dialog";
import { ConfirmDialogService } from "../../../core/services/confirm-dialog.service";
import { ContractCollection } from "./contract-collection/contract-collection";
import { ContractInstallments } from "./contract-installments/contract-installments";
import { ChangeHistory } from "../../../shared/change-history/change-history";
import { CANCELLATION_REASONS, CancellationReasonCode, cancellationReasonLabel } from "../../../core/models/history.model";

/**
 * Question posée quand les éléments changent et qu'un montant à payer existe déjà.
 * Le contrat fait office de facture : en interne c'est un enregistrement Invoice
 * de type "contract" (numéro, taxes figées) qui sert au bilan de fin d'année.
 */
interface InvoiceQuestion {
  invoice: Invoice;
  /** "draft" : pas encore envoyé ; "issued" : déjà envoyé au client (corrigé sous le même numéro). */
  mode: "draft" | "issued";
  newTotal: number;
}

const toItemDraft = (item: ContractItem): ContractItem => ({
  Description: item.Description,
  Quantity: Number(item.Quantity),
  UnitPrice: Number(item.UnitPrice)
});

@Component({
  selector: "app-contract-detail",
  imports: [FormsModule, RouterLink, ContractItemsEditor, PdfDialog, ContractInstallments, ChangeHistory, ContractCollection],
  templateUrl: "./contract-detail.html",
  styleUrl: "./contract-detail.scss"
})
export class ContractDetail implements OnInit {
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly contractService = inject(ContractService);
  private readonly routeService = inject(RouteService);
  private readonly invoiceService = inject(InvoiceService);

  private readonly questionDialog = viewChild<ElementRef<HTMLDialogElement>>("questionDialog");
  private readonly sendDialog = viewChild<PdfDialog>("sendDialog");
  private readonly cancelDialog = viewChild<ElementRef<HTMLDialogElement>>("cancelDialog");
  private readonly history = viewChild(ChangeHistory);

  readonly cancellationReasons = CANCELLATION_REASONS;
  readonly cancellationReasonLabel = cancellationReasonLabel;
  /** Dialogue d'annulation : motif obligatoire, précisions obligatoires pour « Autre ». */
  cancelReasonCode: CancellationReasonCode | "" = "";
  cancelReason = "";
  readonly cancelConsequence = signal("");
  readonly cancelError = signal<string | null>(null);

  /** Aperçu du contrat PDF dans le dialogue d'envoi (null = en chargement). */
  readonly previewPdf = signal<Blob | null>(null);
  readonly sendDialogOpen = signal(false);

  readonly contract = signal<Contract | null>(null);
  readonly routes = signal<RouteModel[]>([]);
  readonly invoices = signal<Invoice[]>([]);
  readonly itemSuggestions = signal<string[]>([]);
  readonly items = signal<ContractItem[]>([]);
  readonly error = signal<string | null>(null);
  readonly info = signal<string | null>(null);
  readonly saving = signal(false);
  readonly question = signal<InvoiceQuestion | null>(null);

  /** Montant à payer en cours : le plus récent non annulé (au plus un par contrat). */
  readonly activeInvoice = computed(() =>
    [...this.invoices()].sort((a, b) => b.Id - a.Id).find((invoice) => invoice.Status !== "cancelled") ?? null
  );
  readonly cancelledInvoices = computed(() => this.invoices().filter((invoice) => invoice.Status === "cancelled"));

  /**
   * Suppression possible tant que rien n'a été envoyé au client (même annulé depuis).
   * Le serveur vérifie aussi les passages de tournée.
   */
  readonly canDelete = computed(() =>
    this.invoices().every((invoice) => !invoice.IssuedAt && (invoice.Status === "draft" || invoice.Status === "cancelled"))
  );
  /** Contrat à 0 $ (démo, contrat gratuit) : rien à percevoir. */
  readonly isFree = computed(() => Number(this.activeInvoice()?.Amount ?? this.contract()?.Price ?? -1) === 0);

  readonly statusLabels = CONTRACT_PAYMENT_LABELS;
  /** Le client a choisi de ne pas mettre à jour le montant après une modification des éléments. */
  readonly amountOutOfSync = computed(() => {
    const invoice = this.activeInvoice();
    const contract = this.contract();
    return !!invoice && !!contract && invoice.Status !== "paid" && Number(invoice.Subtotal) !== Number(contract.Price);
  });
  readonly formatMoney = formatMoney;
  /** Avec versements, l'échéance du paiement suit le prochain versement : pas de date à choisir à l'envoi. */
  readonly hasInstallments = computed(() => (this.contract()?.Installments?.length ?? 0) > 0);

  form: Partial<Contract> = {};
  dueDate = "";

  private contractId!: number;

  async ngOnInit(): Promise<void> {
    this.contractId = Number(this.route.snapshot.paramMap.get("id"));
    try {
      const [contract, routes, invoices, suggestions] = await Promise.all([
        this.contractService.getContract(this.contractId),
        this.routeService.getRoutes(),
        this.invoiceService.getInvoices({ contractId: this.contractId }),
        this.contractService.getItemSuggestions()
      ]);
      this.routes.set(routes);
      this.invoices.set(invoices);
      this.itemSuggestions.set(suggestions);
      this.applyContract(contract);
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  private applyContract(contract: Contract): void {
    this.contract.set(contract);
    this.form = { ...contract };
    this.items.set((contract.Items ?? []).map(toItemDraft));
  }

  /** Versements modifiés ou reçus : seuls les versements et le paiement changent, le formulaire en cours est gardé. */
  async onInstallmentsChanged({ contract, message, resendable }: { contract: Contract; message: string; resendable?: boolean }): Promise<void> {
    this.contract.update((current) => (current ? { ...current, Installments: contract.Installments } : contract));
    this.error.set(null);
    try {
      await this.reloadInvoices();
      void this.history()?.reload();
      this.info.set(this.activeInvoice()?.Status === "paid" ? `${message} Le contrat est entièrement payé.` : message);
    } catch (e) {
      this.error.set((e as Error).message);
      return;
    }
    // Calendrier des versements modifié : il est imprimé sur le contrat
    if (resendable) await this.offerResend();
  }

  /**
   * Service suspendu ou repris : la route a pu changer. Seuls ces champs sont
   * repris dans le formulaire (les autres modifications en cours sont gardées).
   */
  onCollectionChanged({ contract, message }: { contract: Contract; message: string }): void {
    const patch = {
      RouteId: contract.RouteId,
      RouteSequence: contract.RouteSequence,
      Route: contract.Route,
      ServiceSuspendedAt: contract.ServiceSuspendedAt,
      ServiceSuspendedReason: contract.ServiceSuspendedReason,
      SuspendedFromRouteId: contract.SuspendedFromRouteId
    };
    this.contract.update((current) => (current ? { ...current, ...patch } : current));
    this.form = { ...this.form, RouteId: contract.RouteId };
    this.error.set(null);
    this.info.set(message);
    void this.history()?.reload();
  }

  onCollectionNotified(message: string): void {
    this.error.set(null);
    this.info.set(message);
    void this.history()?.reload();
  }

  onInstallmentsFailed(message: string): void {
    this.info.set(null);
    this.error.set(message);
  }

  private itemsChanged(): boolean {
    const saved = (this.contract()?.Items ?? []).map(toItemDraft);
    const current = withoutBlankItems(this.items()).map((item) => ({ ...toItemDraft(item), Description: item.Description.trim() }));
    return JSON.stringify(saved) !== JSON.stringify(current);
  }

  /** Enregistrer : si les lignes changent et qu'une facture non payée existe, on demande quoi en faire. */
  save(): void {
    const invoice = this.activeInvoice();
    if (invoice && this.itemsChanged() && invoice.Status !== "paid") {
      this.question.set({
        invoice,
        mode: invoice.Status === "draft" ? "draft" : "issued",
        newTotal: computeTotals(withoutBlankItems(this.items())).total
      });
      this.questionDialog()?.nativeElement.showModal();
      return;
    }
    void this.persist("none");
  }

  answer(action: ContractInvoiceAction | null): void {
    this.questionDialog()?.nativeElement.close();
    this.question.set(null);
    if (action) void this.persist(action);
  }

  /** Champs du formulaire (hors éléments) : sert à savoir si quelque chose a changé. */
  private formSnapshot(source: Partial<Contract>): string {
    const routeId = source.RouteId ? Number(source.RouteId) : null;
    return JSON.stringify([routeId, source.StartDate ?? null, source.EndDate ?? null, source.Status ?? null, (source.Notes ?? "").trim()]);
  }

  private async persist(invoiceAction: ContractInvoiceAction): Promise<void> {
    const saved = this.contract();
    const modified = !saved
      || this.itemsChanged()
      || this.formSnapshot(this.form) !== this.formSnapshot(saved);
    const paidInvoice = this.activeInvoice()?.Status === "paid" && this.itemsChanged() ? this.activeInvoice() : null;
    this.saving.set(true);
    this.error.set(null);
    this.info.set(null);
    try {
      const updated = await this.contractService.updateContract(this.contractId, {
        RouteId: this.form.RouteId ? Number(this.form.RouteId) : null,
        StartDate: this.form.StartDate,
        EndDate: this.form.EndDate,
        Status: this.form.Status,
        Notes: this.form.Notes,
        Items: withoutBlankItems(this.items()),
        invoiceAction
      });
      this.applyContract(updated);
      await this.reloadInvoices();
      void this.history()?.reload();
      this.info.set(this.syncMessage(updated, paidInvoice));
    } catch (e) {
      this.error.set((e as Error).message);
      return;
    } finally {
      this.saving.set(false);
    }
    // Rien n'a changé (Enregistrer cliqué deux fois) : pas de question inutile
    if (modified) await this.offerResend();
  }

  /**
   * Contrat déjà envoyé au client et modifié : on demande s'il faut lui
   * renvoyer le contrat à jour par courriel (le serveur garde les dates
   * d'émission et d'échéance ; seul le contenu change).
   */
  private async offerResend(): Promise<void> {
    const contract = this.contract();
    const invoice = this.activeInvoice();
    if (!contract || contract.Status === "cancelled" || !invoice || !this.isIssued(invoice)) return;

    const email = contract.Client?.Email?.trim();
    const saved = this.info() ?? "Contrat enregistré.";
    if (!email) {
      this.info.set(`${saved} Le contrat avait déjà été envoyé au client, mais il n'a pas d'adresse courriel : téléchargez le contrat à jour pour le lui remettre.`);
      return;
    }
    const confirmed = await this.confirmDialog.ask({
      title: "Renvoyer le contrat au client ?",
      message: `Ce contrat a déjà été envoyé au client. Lui renvoyer le contrat modifié (N° ${invoice.InvoiceNumber}, ${formatMoney(invoice.Amount)}) par courriel à ${email} ?`,
      confirmLabel: "Renvoyer par courriel",
      cancelLabel: "Pas maintenant"
    });
    if (confirmed) {
      await this.sendByEmail(saved);
    } else {
      this.info.set(`${saved} Le contrat n'a pas été renvoyé au client (bouton « Renvoyer au client » au besoin).`);
    }
  }

  private syncMessage(updated: Contract, paidInvoice: Invoice | null): string {
    const number = updated.InvoiceSync?.invoiceNumber;
    switch (updated.InvoiceSync?.action) {
      case "updated":
        return "Contrat enregistré. Montant à payer mis à jour.";
      case "replaced":
        return `Contrat enregistré. Montant corrigé émis (N° ${number}), à renvoyer au client. L'ancien est annulé.`;
      case "created":
        return `Contrat enregistré. Montant à payer établi (N° ${number}).`;
      case "cancelled":
        return `Contrat annulé. Le montant à payer (N° ${number}) a été annulé.`;
      default:
        return paidInvoice
          ? "Contrat enregistré. Le contrat est déjà payé : le montant payé n'a pas été modifié."
          : "Contrat enregistré.";
    }
  }

  private async reloadInvoices(): Promise<void> {
    this.invoices.set(await this.invoiceService.getInvoices({ contractId: this.contractId }));
    this.dueDate = "";
  }

  private async invoiceAction(run: () => Promise<unknown>, message: string): Promise<void> {
    this.saving.set(true);
    this.error.set(null);
    this.info.set(null);
    try {
      await run();
      await this.reloadInvoices();
      void this.history()?.reload();
      this.info.set(message);
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.saving.set(false);
    }
  }

  generateInvoice(): Promise<void> {
    return this.invoiceAction(() => this.invoiceService.createFromContract(this.contractId), "Montant à payer établi à partir des éléments du contrat.");
  }

  /** Envoyé autrement (remis en main propre, poste...) : aucun courriel ne part. */
  async markSent(invoice: Invoice): Promise<void> {
    if (!(await this.confirmDialog.ask({ message: "Marquer le contrat comme envoyé au client sans l'envoyer par courriel ? Il restera modifiable ; on vous proposera de le renvoyer après une modification.", confirmLabel: "Marquer envoyé" }))) return;
    return this.invoiceAction(
      () => this.invoiceService.markSent(invoice.Id, this.dueDate || undefined),
      "Contrat marqué envoyé au client."
    );
  }

  /** Ouvre l'aperçu du contrat tel qu'il sera envoyé (vrai PDF). */
  async openSendDialog(): Promise<void> {
    this.error.set(null);
    this.previewPdf.set(null);
    this.sendDialogOpen.set(true);
    this.sendDialog()?.open();
    try {
      this.previewPdf.set(await this.contractService.getDocument(this.contractId, this.dueDate || undefined));
    } catch (e) {
      this.closeSendDialog();
      this.error.set((e as Error).message);
    }
  }

  closeSendDialog(): void {
    this.sendDialog()?.close();
  }

  /** `before` : message de l'action précédente à garder devant le résultat de l'envoi. */
  async sendByEmail(before?: string): Promise<void> {
    this.saving.set(true);
    this.error.set(null);
    this.info.set(null);
    try {
      const result = await this.contractService.sendToClient(this.contractId, this.dueDate || undefined);
      this.closeSendDialog();
      await this.reloadInvoices();
      void this.history()?.reload();
      this.info.set(
        (before ? `${before} ` : "") +
        `Contrat envoyé par courriel à ${result.sentTo}.` +
          (result.dryRun ? " Mode test (SMTP non configuré ou CONTRACT_EMAIL_DRY_RUN=true) : le courriel a seulement été journalisé, rien n'est parti." : "")
      );
    } catch (e) {
      this.error.set((e as Error).message);
      this.closeSendDialog();
    } finally {
      this.saving.set(false);
    }
  }

  async download(invoice: Invoice): Promise<void> {
    this.error.set(null);
    try {
      const pdf = this.previewPdf() && this.sendDialogOpen()
        ? this.previewPdf()!
        : await this.contractService.getDocument(this.contractId, this.dueDate || undefined);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(pdf);
      link.download = `Contrat-${this.contract()?.Reference}-${invoice.InvoiceNumber}.pdf`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  async markPaid(invoice: Invoice): Promise<void> {
    if (!(await this.confirmDialog.ask({ message: `Marquer le contrat comme payé (${formatMoney(invoice.Amount)}) ?`, confirmLabel: "Marquer payé" }))) return;
    return this.invoiceAction(() => this.invoiceService.markPaid(invoice.Id), "Contrat payé.");
  }

  /** Annuler : le contrat reste dans l'historique ; son montant non payé est annulé. Le motif est obligatoire. */
  cancelContract(): void {
    const contract = this.contract();
    if (!contract) return;
    const invoice = this.activeInvoice();
    this.cancelConsequence.set(
      !invoice ? ""
      : invoice.Status === "paid" ? `Il est déjà payé (${formatMoney(invoice.Amount)}) : le paiement reste, un remboursement se règle à part.`
      : invoice.Status === "draft" ? "Le montant à payer (pas encore envoyé) sera annulé."
      : `Le montant envoyé au client (N° ${invoice.InvoiceNumber}, ${formatMoney(invoice.Amount)}) sera annulé et conservé dans l'historique.`
    );
    this.cancelReasonCode = "";
    this.cancelReason = "";
    this.cancelError.set(null);
    this.cancelDialog()?.nativeElement.showModal();
  }

  closeCancelDialog(): void {
    this.cancelDialog()?.nativeElement.close();
  }

  async confirmCancel(): Promise<void> {
    const code = this.cancelReasonCode;
    if (!code) {
      this.cancelError.set("Choisissez le motif de l'annulation.");
      return;
    }
    if (code === "other" && !this.cancelReason.trim()) {
      this.cancelError.set("Précisez le motif de l'annulation.");
      return;
    }
    this.saving.set(true);
    this.cancelError.set(null);
    this.error.set(null);
    this.info.set(null);
    try {
      const updated = await this.contractService.cancelContract(this.contractId, code, this.cancelReason.trim());
      this.closeCancelDialog();
      this.applyContract(updated);
      await this.reloadInvoices();
      void this.history()?.reload();
      const sync = updated.InvoiceSync;
      this.info.set(
        sync?.action === "cancelled" ? `Contrat annulé. Le montant à payer (N° ${sync.invoiceNumber}) a été annulé.`
        : sync?.action === "paid" ? "Contrat annulé. Il était déjà payé : le paiement est conservé."
        : "Contrat annulé."
      );
    } catch (e) {
      this.cancelError.set((e as Error).message);
    } finally {
      this.saving.set(false);
    }
  }

  /** Supprimer : définitif, réservé aux contrats jamais envoyés au client (créés par erreur). */
  async deleteContract(): Promise<void> {
    const contract = this.contract();
    if (!contract) return;
    const confirmed = await this.confirmDialog.ask({
      title: "Supprimer le contrat",
      message: `Supprimer définitivement le contrat ${contract.Reference} ? Ses éléments et son montant à payer (jamais envoyé) seront effacés. Cette action est irréversible.`,
      confirmLabel: "Supprimer",
      cancelLabel: "Retour",
      danger: true
    });
    if (!confirmed) return;

    this.saving.set(true);
    this.error.set(null);
    this.info.set(null);
    try {
      await this.contractService.deleteContract(this.contractId);
      void this.router.navigate(["/contrats"]);
    } catch (e) {
      this.error.set((e as Error).message);
      this.saving.set(false);
    }
  }

  /** Date d'annulation lisible (heure du Québec). */
  formatCancelledAt(value: string | null | undefined): string {
    return value ? new Intl.DateTimeFormat("fr-CA", { dateStyle: "long", timeZone: "America/Toronto" }).format(new Date(value)) : "";
  }

  isIssued(invoice: Invoice): boolean {
    return ISSUED_STATUSES.includes(invoice.Status);
  }
}
