import { Component, computed, inject, OnInit, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ActivatedRoute, Router } from "@angular/router";
import { ClientService } from "../../../core/services/client.service";
import { Client } from "../../../core/models/domain.model";
import { contactErrors, emailError, phoneError } from "../../../core/utils/contact-validation";
import { buildClientSearchIndex, clientDisplayName, searchClients } from "../../../core/utils/client-search";

/** Suggestions affichées sous le champ pendant la frappe. */
const MAX_SUGGESTIONS = 8;
/** Délai avant de mettre l'URL à jour (?q=), pour ne pas réécrire l'historique à chaque touche. */
const URL_SYNC_DELAY_MS = 300;

@Component({
  selector: "app-clients-list",
  imports: [FormsModule],
  templateUrl: "./clients-list.html",
  styleUrl: "./clients-list.scss"
})
export class ClientsList implements OnInit {
  private readonly clientService = inject(ClientService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  /** Tous les clients actifs, chargés une fois : la recherche filtre en mémoire, sans aller-retour serveur. */
  private readonly allClients = signal<Client[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly emailError = emailError;
  readonly phoneError = phoneError;
  readonly showForm = signal(false);
  readonly saving = signal(false);
  readonly displayName = clientDisplayName;

  readonly query = signal("");
  readonly suggestionsOpen = signal(false);
  /** -1 : aucune suggestion surlignée (Entrée ferme simplement la liste). */
  readonly activeIndex = signal(-1);

  private readonly searchIndex = computed(() => buildClientSearchIndex(this.allClients()));
  /** Le tableau suit la frappe en direct. */
  readonly clients = computed(() => searchClients(this.searchIndex(), this.query()));
  readonly suggestions = computed(() => (this.query().trim() ? this.clients().slice(0, MAX_SUGGESTIONS) : []));
  readonly moreCount = computed(() => this.clients().length - this.suggestions().length);
  readonly showSuggestions = computed(() => this.suggestionsOpen() && this.query().trim().length > 0);

  form: Partial<Client> = {};
  private urlSyncTimer?: ReturnType<typeof setTimeout>;

  async ngOnInit(): Promise<void> {
    // ?q= : la recherche est conservée au retour de la fiche client (bouton Précédent).
    this.query.set(this.route.snapshot.queryParamMap.get("q") ?? "");
    await this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.allClients.set(await this.clientService.getClients());
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.loading.set(false);
    }
  }

  onSearchInput(value: string): void {
    this.query.set(value);
    this.activeIndex.set(-1);
    this.suggestionsOpen.set(true);
    clearTimeout(this.urlSyncTimer);
    this.urlSyncTimer = setTimeout(() => this.syncUrl(), URL_SYNC_DELAY_MS);
  }

  onSearchKeydown(event: KeyboardEvent): void {
    const last = this.suggestions().length - 1;
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        this.suggestionsOpen.set(true);
        this.activeIndex.update((index) => Math.min(index + 1, last));
        break;
      case "ArrowUp":
        event.preventDefault();
        this.activeIndex.update((index) => Math.max(index - 1, -1));
        break;
      case "Enter": {
        event.preventDefault();
        const client = this.showSuggestions() ? this.suggestions()[this.activeIndex()] : undefined;
        // Un seul résultat : Entrée ouvre directement la fiche.
        const target = client ?? (this.clients().length === 1 ? this.clients()[0] : undefined);
        if (target) void this.open(target);
        else this.suggestionsOpen.set(false);
        break;
      }
      case "Escape":
        event.preventDefault();
        if (this.showSuggestions()) this.suggestionsOpen.set(false);
        else this.clearSearch();
        break;
    }
  }

  /** mousedown (et non click) : s'exécute avant le blur du champ qui fermerait la liste. */
  onSuggestionMouseDown(event: MouseEvent, client: Client): void {
    event.preventDefault();
    void this.open(client);
  }

  clearSearch(): void {
    this.onSearchInput("");
    this.suggestionsOpen.set(false);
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
    // L'URL doit porter la recherche avant de quitter la page, sinon Précédent la perd.
    clearTimeout(this.urlSyncTimer);
    await this.syncUrl();
    await this.router.navigate(["/clients", client.Id]);
  }

  private async syncUrl(): Promise<void> {
    const q = this.query().trim() || null;
    if (q === this.route.snapshot.queryParamMap.get("q")) return;
    await this.router.navigate([], { relativeTo: this.route, queryParams: { q }, replaceUrl: true });
  }
}
