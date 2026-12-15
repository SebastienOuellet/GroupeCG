import { Injectable, signal } from "@angular/core";

export interface ConfirmOptions {
  message: string;
  title?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Action destructive (désactiver, annuler une facture...) : bouton rouge. */
  danger?: boolean;
}

export type ConfirmRequest = Required<ConfirmOptions>;

const DEFAULTS: Omit<ConfirmRequest, "message"> = {
  title: "Confirmation",
  confirmLabel: "Confirmer",
  cancelLabel: "Annuler",
  danger: false
};

/**
 * Remplace window.confirm() par une boîte intégrée à l'app (composant <app-confirm-dialog> monté dans app.html).
 * Usage : `if (!(await this.confirmDialog.ask("Désactiver ce client ?"))) return;`
 */
@Injectable({ providedIn: "root" })
export class ConfirmDialogService {
  readonly current = signal<ConfirmRequest | null>(null);
  private resolve: ((confirmed: boolean) => void) | null = null;

  ask(options: string | ConfirmOptions): Promise<boolean> {
    // Une seule boîte à la fois : une demande précédente restée ouverte vaut un refus.
    this.answer(false);
    const request = typeof options === "string" ? { message: options } : options;
    this.current.set({ ...DEFAULTS, ...request });
    return new Promise<boolean>((resolve) => (this.resolve = resolve));
  }

  answer(confirmed: boolean): void {
    const resolve = this.resolve;
    this.resolve = null;
    this.current.set(null);
    resolve?.(confirmed);
  }
}
