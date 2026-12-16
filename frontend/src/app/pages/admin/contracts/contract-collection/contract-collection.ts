import { Component, computed, effect, inject, input, output, signal, untracked } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { RouterLink } from "@angular/router";
import { Contract } from "../../../../core/models/domain.model";
import { CollectionItem } from "../../../../core/models/collection.model";
import { formatMoney } from "../../../../core/models/billing";
import { CollectionService } from "../../../../core/services/collection.service";
import { ConfirmDialogService } from "../../../../core/services/confirm-dialog.service";

/** Motif proposé quand le paiement est en souffrance (modifiable). */
const DEFAULT_REASON = "Paiement en souffrance";

/**
 * Fiche contrat › Impayé et service : situation du paiement (en souffrance,
 * montant échu, rappels envoyés), rappel par courriel, suspension et reprise
 * du service. La suspension change la route du contrat : le parent reçoit
 * le contrat à jour par `changed`.
 */
@Component({
  selector: "app-contract-collection",
  imports: [FormsModule, RouterLink],
  templateUrl: "./contract-collection.html",
  styles: `
    .collection__figures { display: flex; flex-wrap: wrap; gap: 0.75rem 2rem; margin: 0.5rem 0 1rem; }
    .collection__figure { display: flex; flex-direction: column; }
    .collection__figure span { font-size: 0.8125rem; color: #7a8591; }
    .collection__figure strong { font-size: 1.125rem; }
    .collection__figure--alert strong { color: #a35200; }
    .collection__suspend { margin-top: 0.75rem; padding-top: 0.75rem; border-top: 1px solid #e3e6ea; }
    .collection__suspend textarea { width: 100%; min-height: 4rem; }
    .collection__actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
    @media (max-width: 720px) {
      .collection__actions button { flex: 1 1 100%; min-height: 44px; }
    }
  `
})
export class ContractCollection {
  private readonly collectionService = inject(CollectionService);
  private readonly confirmDialog = inject(ConfirmDialogService);

  readonly contract = input.required<Contract>();
  readonly disabled = input(false);

  /** Suspension ou reprise : contrat à jour (route, suspension) et message. */
  readonly changed = output<{ contract: Contract; message: string }>();
  /** Rappel envoyé : message seulement. */
  readonly notified = output<string>();
  readonly failed = output<string>();

  readonly situation = signal<CollectionItem | null>(null);
  readonly busy = signal(false);
  readonly suspendFormOpen = signal(false);
  reason = "";
  removeFromRoute = true;

  readonly formatMoney = formatMoney;
  readonly isActive = computed(() => this.contract().Status === "active");
  /** Rien à montrer pour un brouillon, un contrat terminé ou annulé sans suspension. */
  readonly visible = computed(() => {
    const s = this.situation();
    return !!s && (this.isActive() || s.suspended || s.overdue);
  });

  constructor() {
    // Recharge quand le contrat change (versement reçu, paiement modifié…)
    effect(() => {
      const id = this.contract().Id;
      untracked(() => this.load(id));
    });
  }

  private async load(id: number): Promise<void> {
    try {
      this.situation.set(await this.collectionService.getForContract(id));
    } catch (e) {
      this.failed.emit((e as Error).message);
    }
  }

  openSuspendForm(): void {
    this.reason = this.situation()?.overdue ? DEFAULT_REASON : "";
    this.removeFromRoute = true;
    this.suspendFormOpen.set(true);
  }

  async sendReminder(): Promise<void> {
    const s = this.situation();
    if (!s) return;
    const ok = await this.confirmDialog.ask({
      title: "Rappel de paiement",
      message: `Envoyer un rappel de paiement de ${formatMoney(s.amountDue)} à ${this.contract().Client?.Email} ?`,
      confirmLabel: "Envoyer"
    });
    if (!ok) return;
    await this.run(async () => {
      const result = await this.collectionService.sendReminder(this.contract().Id);
      this.situation.set(result.situation);
      this.notified.emit(
        result.dryRun
          ? `Rappel préparé pour ${result.sentTo}, mais le courriel n'est pas parti (envoi désactivé sur le serveur).`
          : `Rappel de paiement envoyé à ${result.sentTo}.`
      );
    });
  }

  async suspend(): Promise<void> {
    const reason = this.reason.trim();
    if (!reason) {
      this.failed.emit("Indiquez le motif de la suspension.");
      return;
    }
    await this.run(async () => {
      const result = await this.collectionService.suspend(this.contract().Id, reason, this.removeFromRoute);
      this.situation.set(result);
      this.suspendFormOpen.set(false);
      this.changed.emit({
        contract: result.Contract,
        message: result.Contract.SuspendedFromRouteId
          ? "Service suspendu : l'adresse est retirée de sa route et ne reçoit plus les avis de passage."
          : "Service suspendu : l'adresse sera sautée pendant les tournées et ne reçoit plus les avis de passage."
      });
    });
  }

  async resume(): Promise<void> {
    const ok = await this.confirmDialog.ask({
      title: "Reprendre le service",
      message: "Reprendre le service pour ce contrat ? L'adresse sera de nouveau desservie pendant les tournées.",
      confirmLabel: "Reprendre"
    });
    if (!ok) return;
    await this.run(async () => {
      const result = await this.collectionService.resume(this.contract().Id);
      this.situation.set(result);
      this.changed.emit({
        contract: result.Contract,
        message: result.routeRestored
          ? `Service repris : l'adresse est remise dans la route ${result.routeRestored.Name}, à placer dans l'ordre de passage.`
          : "Service repris."
      });
    });
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    try {
      await action();
    } catch (e) {
      this.failed.emit((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
}
