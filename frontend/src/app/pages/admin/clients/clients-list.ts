import { Component, computed, inject, OnInit, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ActivatedRoute, Router } from "@angular/router";
import { ClientService } from "../../../core/services/client.service";
import { Client } from "../../../core/models/domain.model";
import { contactErrors, emailError, phoneError } from "../../../core/utils/contact-validation";
import { buildClientSearchIndex, clientDisplayName, searchClients } from "../../../core/utils/client-search";
import { UrlQuerySync } from "../../../core/utils/url-query-sync";
import { SearchSuggest } from "../../../shared/search-suggest/search-suggest";

/** Suggestions affichées sous le champ pendant la frappe. */
const MAX_SUGGESTIONS = 8;

@Component({
  selector: "app-clients-list",
  imports: [FormsModule, SearchSuggest],
  templateUrl: "./clients-list.html"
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
  private readonly searchIndex = computed(() => buildClientSearchIndex(this.allClients()));
  /** Le tableau suit la frappe en direct. */
  readonly clients = computed(() => searchClients(this.searchIndex(), this.query()));
  readonly suggestions = computed(() => (this.query().trim() ? this.clients().slice(0, MAX_SUGGESTIONS) : []));
  readonly moreCount = computed(() => this.clients().length - this.suggestions().length);
  /** Entrée sans suggestion surlignée : ouvre la fiche s'il ne reste qu'un client. */
  readonly singleResult = computed(() => (this.clients().length === 1 ? this.clients()[0] : null));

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
      this.allClients.set(await this.clientService.getClients());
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
