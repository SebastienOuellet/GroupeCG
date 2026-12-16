import { Component, computed, inject, OnInit, signal } from "@angular/core";
import { NgTemplateOutlet } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { ActivatedRoute, Router } from "@angular/router";
import { ClientService } from "../../../core/services/client.service";
import { Client } from "../../../core/models/domain.model";
import { contactErrors, emailError, phoneError } from "../../../core/utils/contact-validation";
import { buildClientSearchIndex, clientDisplayName, searchClients } from "../../../core/utils/client-search";
import { normalizeSearch } from "../../../core/utils/text-search";
import { UrlQuerySync } from "../../../core/utils/url-query-sync";
import { SearchSuggest } from "../../../shared/search-suggest/search-suggest";

/** Suggestions affichées sous le champ pendant la frappe. */
const MAX_SUGGESTIONS = 8;

/** Tri et filtres du tableau, gardés pour la session : retrouvés au retour d'une fiche. */
const VIEW_STORAGE_KEY = "clients-list-view";

export type ClientSortKey = "number" | "name" | "email" | "phone" | "contract" | "status";
type SortDirection = "asc" | "desc";

export const STATUS_FILTER = { ACTIVE: "active", INACTIVE: "inactive", ALL: "all" } as const;
type StatusFilter = (typeof STATUS_FILTER)[keyof typeof STATUS_FILTER];

export const CONTRACT_FILTER = { ALL: "all", WITH: "with", WITHOUT: "without" } as const;
type ContractFilter = (typeof CONTRACT_FILTER)[keyof typeof CONTRACT_FILTER];

interface ColumnFilters {
  number: string;
  name: string;
  email: string;
  phone: string;
  contract: ContractFilter;
  status: StatusFilter;
}

interface ListView {
  sortKey: ClientSortKey;
  sortDir: SortDirection;
  filters: ColumnFilters;
}

const DEFAULT_VIEW: ListView = {
  sortKey: "number",
  sortDir: "asc",
  filters: { number: "", name: "", email: "", phone: "", contract: CONTRACT_FILTER.ALL, status: STATUS_FILTER.ACTIVE }
};

const digitsOnly = (value: unknown): string => String(value ?? "").replace(/\D/g, "");
const hasActiveContract = (client: Client): boolean => (client.ActiveContractCount ?? 0) > 0;

/** Valeur de tri d'une colonne ; les cases vides vont toujours à la fin. */
const sortValue = (client: Client, key: ClientSortKey): string | number | null => {
  switch (key) {
    case "number":
      return client.ClientNumber;
    case "name":
      return normalizeSearch(clientDisplayName(client)) || null;
    case "email":
      return client.Email ? client.Email.toLowerCase() : null;
    case "phone":
      return digitsOnly(client.Phone) || null;
    case "contract":
      // Croissant : contrat actif d'abord (saison la plus récente en tête), puis sans contrat.
      return hasActiveContract(client) ? -(client.ActiveContractSeason ?? 1) : 0;
    case "status":
      return client.IsActive ? 0 : 1;
  }
};

const loadView = (): ListView => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(VIEW_STORAGE_KEY) || "null");
    return saved ? { ...DEFAULT_VIEW, ...saved, filters: { ...DEFAULT_VIEW.filters, ...saved.filters } } : DEFAULT_VIEW;
  } catch {
    return DEFAULT_VIEW;
  }
};

@Component({
  selector: "app-clients-list",
  imports: [FormsModule, NgTemplateOutlet, SearchSuggest],
  templateUrl: "./clients-list.html",
  styleUrl: "./clients-list.scss"
})
export class ClientsList implements OnInit {
  private readonly clientService = inject(ClientService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  /** Tous les clients (inactifs compris), chargés une fois : recherche, filtres et tri se font en mémoire. */
  private readonly allClients = signal<Client[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly emailError = emailError;
  readonly phoneError = phoneError;
  readonly showForm = signal(false);
  readonly saving = signal(false);
  readonly displayName = clientDisplayName;

  readonly query = signal("");
  private readonly initialView = loadView();
  readonly sortKey = signal<ClientSortKey>(this.initialView.sortKey);
  readonly sortDir = signal<SortDirection>(this.initialView.sortDir);
  readonly filters = signal<ColumnFilters>(this.initialView.filters);
  readonly STATUS_FILTER = STATUS_FILTER;
  readonly CONTRACT_FILTER = CONTRACT_FILTER;
  readonly hasActiveContract = hasActiveContract;

  /** Filtres de colonnes appliqués avant la recherche : les suggestions les respectent aussi. */
  private readonly filtered = computed(() => {
    const f = this.filters();
    const name = normalizeSearch(f.name.trim());
    const email = normalizeSearch(f.email.trim());
    const phone = digitsOnly(f.phone);
    const number = f.number.trim();
    return this.allClients().filter(
      (client) =>
        (f.status === STATUS_FILTER.ALL || client.IsActive === (f.status === STATUS_FILTER.ACTIVE)) &&
        (f.contract === CONTRACT_FILTER.ALL || hasActiveContract(client) === (f.contract === CONTRACT_FILTER.WITH)) &&
        (!number || String(client.ClientNumber).includes(number)) &&
        (!name || normalizeSearch(clientDisplayName(client)).includes(name)) &&
        (!email || normalizeSearch(client.Email || "").includes(email)) &&
        (!phone || digitsOnly(client.Phone).includes(phone))
    );
  });
  private readonly searchIndex = computed(() => buildClientSearchIndex(this.filtered()));
  private readonly found = computed(() => searchClients(this.searchIndex(), this.query()));
  /** Le tableau suit la frappe et les filtres en direct, trié selon la colonne choisie. */
  readonly clients = computed(() => {
    const key = this.sortKey();
    const factor = this.sortDir() === "asc" ? 1 : -1;
    return [...this.found()].sort((a, b) => {
      const va = sortValue(a, key);
      const vb = sortValue(b, key);
      if (va === vb) return a.ClientNumber - b.ClientNumber;
      if (va === null) return 1;
      if (vb === null) return -1;
      const diff = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb), "fr");
      return (diff || a.ClientNumber - b.ClientNumber) * factor;
    });
  });
  readonly totalCount = computed(() => this.allClients().length);
  readonly hasColumnFilters = computed(() => JSON.stringify(this.filters()) !== JSON.stringify(DEFAULT_VIEW.filters));
  /** Suggestions dans l'ordre de la recherche (numéro exact en tête), pas dans l'ordre du tableau. */
  readonly suggestions = computed(() => (this.query().trim() ? this.found().slice(0, MAX_SUGGESTIONS) : []));
  readonly moreCount = computed(() => this.found().length - this.suggestions().length);
  /** Entrée sans suggestion surlignée : ouvre la fiche s'il ne reste qu'un client. */
  readonly singleResult = computed(() => (this.found().length === 1 ? this.found()[0] : null));

  sortBy(key: ClientSortKey): void {
    if (this.sortKey() === key) {
      this.sortDir.update((dir) => (dir === "asc" ? "desc" : "asc"));
    } else {
      this.sortKey.set(key);
      this.sortDir.set("asc");
    }
    this.saveView();
  }

  ariaSort(key: ClientSortKey): "ascending" | "descending" | "none" {
    if (this.sortKey() !== key) return "none";
    return this.sortDir() === "asc" ? "ascending" : "descending";
  }

  setFilter<K extends keyof ColumnFilters>(key: K, value: ColumnFilters[K]): void {
    this.filters.update((f) => ({ ...f, [key]: value }));
    this.saveView();
  }

  resetFilters(): void {
    this.filters.set({ ...DEFAULT_VIEW.filters });
    this.saveView();
  }

  private saveView(): void {
    const view: ListView = { sortKey: this.sortKey(), sortDir: this.sortDir(), filters: this.filters() };
    sessionStorage.setItem(VIEW_STORAGE_KEY, JSON.stringify(view));
  }

  form: Partial<Client> = {};
  private readonly urlSync = new UrlQuerySync(this.router, this.route);

  async ngOnInit(): Promise<void> {
    // ?q= : la recherche est conservée au retour de la fiche client (bouton Précédent).
    this.query.set(this.urlSync.initial());
    await this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.allClients.set(await this.clientService.getClients(undefined, { includeInactive: true }));
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.loading.set(false);
    }
  }

  onQueryChange(value: string): void {
    this.urlSync.schedule(value);
  }

  secondary(client: Client): string {
    return [client.Phone, client.Email].filter(Boolean).join(" · ");
  }

  openForm(): void {
    this.form = { SmsConsent: true, EmailConsent: true };
    this.showForm.set(true);
  }

  async save(): Promise<void> {
    const invalid = contactErrors(this.form);
    if (invalid) {
      this.error.set(invalid);
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    try {
      const created = await this.clientService.createClient(this.form);
      this.showForm.set(false);
      await this.router.navigate(["/clients", created.Id]);
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.saving.set(false);
    }
  }

  async open(client: Client): Promise<void> {
    await this.urlSync.flush(this.query());
    await this.router.navigate(["/clients", client.Id]);
  }
}
