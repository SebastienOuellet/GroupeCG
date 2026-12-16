import { Component, inject, OnInit, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { SettingService } from "../../../core/services/setting.service";
import { PaymentReminderSettings } from "../../../core/models/collection.model";
import { SettingsTabs } from "./settings-tabs/settings-tabs";

/**
 * Rappels de paiement automatiques par courriel pour les contrats en
 * souffrance. Désactivés par défaut : on les active ici quand on est prêt.
 */
@Component({
  selector: "app-reminders-settings",
  imports: [FormsModule, SettingsTabs],
  templateUrl: "./reminders-settings.html"
})
export class RemindersSettings implements OnInit {
  private readonly settingService = inject(SettingService);

  readonly error = signal<string | null>(null);
  readonly info = signal<string | null>(null);
  readonly saving = signal(false);
  readonly updatedAt = signal<string | null>(null);
  readonly form = signal<PaymentReminderSettings | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      const response = await this.settingService.getPaymentReminderSettings();
      this.form.set({ ...response.values });
      this.updatedAt.set(response.updatedAt);
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  async save(): Promise<void> {
    const form = this.form();
    if (!form) return;
    this.saving.set(true);
    this.error.set(null);
    this.info.set(null);
    try {
      const response = await this.settingService.updatePaymentReminderSettings({
        enabled: form.enabled,
        firstDelayDays: Number(form.firstDelayDays),
        repeatEveryDays: Number(form.repeatEveryDays),
        maxReminders: Number(form.maxReminders)
      });
      this.form.set({ ...response.values });
      this.updatedAt.set(response.updatedAt);
      this.info.set(
        response.values.enabled
          ? "Rappels automatiques activés : la vérification se fait chaque matin à 9 h."
          : "Enregistré. Les rappels automatiques sont désactivés ; le bouton « Rappel » reste disponible."
      );
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.saving.set(false);
    }
  }
}
