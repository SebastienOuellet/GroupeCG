import { Component, inject, OnInit, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { SettingService } from "../../../core/services/setting.service";
import { TaxNumbers } from "../../../core/models/setting.model";
import { SettingsTabs } from "./settings-tabs/settings-tabs";

/** Numéros de TPS et de TVQ de l'entreprise, imprimés sur les contrats PDF et affichés sur les factures. */
@Component({
  selector: "app-taxes-settings",
  imports: [FormsModule, SettingsTabs],
  templateUrl: "./taxes-settings.html"
})
export class TaxesSettings implements OnInit {
  private readonly settingService = inject(SettingService);

  readonly error = signal<string | null>(null);
  readonly info = signal<string | null>(null);
  readonly saving = signal(false);
  readonly loaded = signal(false);
  readonly updatedAt = signal<string | null>(null);

  form: TaxNumbers = { tpsNumber: "", tvqNumber: "" };

  async ngOnInit(): Promise<void> {
    try {
      const response = await this.settingService.getTaxNumbers();
      this.form = { ...response.values };
      this.updatedAt.set(response.updatedAt);
      this.loaded.set(true);
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  async save(): Promise<void> {
    this.saving.set(true);
    this.error.set(null);
    this.info.set(null);
    try {
      const response = await this.settingService.updateTaxNumbers(this.form);
      this.form = { ...response.values };
      this.updatedAt.set(response.updatedAt);
      this.info.set("Numéros enregistrés. Ils apparaissent maintenant sur les contrats PDF et les factures.");
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.saving.set(false);
    }
  }
}
