import { afterRenderEffect, Component, ElementRef, inject, viewChild } from "@angular/core";
import { ConfirmDialogService } from "../../core/services/confirm-dialog.service";

/** Boîte de confirmation de l'app, pilotée par ConfirmDialogService. Montée une seule fois dans app.html. */
@Component({
  selector: "app-confirm-dialog",
  templateUrl: "./confirm-dialog.html",
  styleUrl: "./confirm-dialog.scss"
})
export class ConfirmDialog {
  readonly service = inject(ConfirmDialogService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>("dialog");
  private readonly confirmButton = viewChild<ElementRef<HTMLButtonElement>>("confirmButton");

  constructor() {
    afterRenderEffect(() => {
      const el = this.dialog().nativeElement;
      if (this.service.current()) {
        if (!el.open) el.showModal();
        this.confirmButton()?.nativeElement.focus();
      } else if (el.open) {
        el.close();
      }
    });
  }

  /** Échap : on garde la main sur la fermeture pour répondre « non ». */
  onCancel(event: Event): void {
    event.preventDefault();
    this.service.answer(false);
  }

  /** Clic sur le fond (hors du panneau) = refus. */
  onDialogClick(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) this.service.answer(false);
  }
}
