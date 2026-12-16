import { Component, computed, inject, OnInit, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { SettingService } from "../../../core/services/setting.service";
import { PaymentScheduleRow } from "../../../core/models/setting.model";
import { SettingsTabs } from "./settings-tabs/settings-tabs";
import {
  evenPercents,
  formatPercent,
  formatShortDate,
  MAX_INSTALLMENTS,
  MONTH_NAMES,
  percentTotal,
  scheduleDate,
  SEASON_FIRST_MONTH
} from "../../../core/utils/installments";

/** Jours par mois (février à 28 : le calendrier revient chaque année). */
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Mois dans l'ordre d'une saison : juillet → juin. */
const SEASON_MONTHS = Array.from({ length: 12 }, (_, i) => ((SEASON_FIRST_MONTH - 1 + i) % 12) + 1);

const currentSeasonYear = (): number => {
  const now = new Date();
  return now.getMonth() + 1 >= SEASON_FIRST_MONTH ? now.getFullYear() : now.getFullYear() - 1;
};

/**
 * Calendrier de versements par défaut : copié sur chaque nouveau contrat
 * (et ajustable ensuite contrat par contrat). Vide = paiement unique.
 */
@Component({
  selector: "app-payments-settings",
  imports: [FormsModule, SettingsTabs],
  templateUrl: "./payments-settings.html"
})
export class PaymentsSettings implements OnInit {
  private readonly settingService = inject(SettingService);

  readonly error = signal<string | null>(null);
  readonly info = signal<string | null>(null);
  readonly saving = signal(false);
  readonly loaded = signal(false);
  readonly updatedAt = signal<string | null>(null);
  readonly rows = signal<PaymentScheduleRow[]>([]);
  private defaults: PaymentScheduleRow[] = [];

  readonly months = SEASON_MONTHS.map((value) => ({ value, label: MONTH_NAMES[value - 1] }));
  readonly maxRows = MAX_INSTALLMENTS;
  readonly seasonYear = currentSeasonYear();
  readonly total = computed(() => percentTotal(this.rows().map((row) => row.percent)));
  readonly totalOk = computed(() => this.rows().length === 0 || this.total() === 100);
  /** Dates que recevrait un contrat de la saison en cours. */
  readonly example = computed(() =>
    this.rows()
      .filter((row) => row.month && row.day)
      .map((row) => scheduleDate(Number(row.month), Number(row.day), this.seasonYear))
      .sort()
      .map((date) => formatShortDate(date))
      .join(", ")
  );
  readonly formatPercent = formatPercent;

  async ngOnInit(): Promise<void> {
    try {
      const response = await this.settingService.getPaymentSchedule();
      this.apply(response.values, response.updatedAt);
      this.defaults = response.defaults;
      this.loaded.set(true);
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  private apply(values: PaymentScheduleRow[], updatedAt: string | null): void {
    this.rows.set(values.map((row) => ({ ...row })));
    this.updatedAt.set(updatedAt);
  }

  maxDay(month: number): number {
    return DAYS_IN_MONTH[Number(month) - 1] ?? 31;
  }

  /** Après une saisie (mois, jour, part) : recalcule le total et l'exemple. */
  touch(): void {
    this.rows.set([...this.rows()]);
  }

  addRow(): void {
    const last = this.rows().at(-1);
    const month = last ? (Number(last.month) % 12) + 1 : 10;
    this.rows.update((rows) => [...rows, { month, day: 15, percent: 0 }]);
  }

  removeRow(index: number): void {
    this.rows.update((rows) => rows.filter((_, i) => i !== index));
  }

  splitEvenly(): void {
    const parts = evenPercents(this.rows().length);
    this.rows.update((rows) => rows.map((row, i) => ({ ...row, percent: parts[i] })));
  }

  restoreDefaults(): void {
    this.rows.set(this.defaults.map((row) => ({ ...row })));
  }

  singlePayment(): void {
    this.rows.set([]);
  }

  async save(): Promise<void> {
    if (!this.totalOk()) {
      this.error.set(`La somme des versements doit faire 100 % (actuellement ${formatPercent(this.total())}).`);
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    this.info.set(null);
    try {
      const rows = this.rows().map((row) => ({ month: Number(row.month), day: Number(row.day), percent: Number(row.percent) }));
      const response = await this.settingService.updatePaymentSchedule(rows);
      this.apply(response.values, response.updatedAt);
      this.info.set(
        response.values.length === 0
          ? "Enregistré : les nouveaux contrats se paieront en un seul montant."
          : "Calendrier enregistré. Il s'applique aux nouveaux contrats ; les contrats existants gardent leurs versements."
      );
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.saving.set(false);
    }
  }
}
