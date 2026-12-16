import { Component, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { RouterLink } from "@angular/router";
import { PortalApiService } from "../../../core/portal/portal-api.service";
import { PortalLoginLinkRequest, PortalLoginLinkResponse } from "../../../core/models/portal.model";
import { environment } from "../../../../environments/environment";

/**
 * Connexion à l'espace client, étape 1 : numéro de référence + courriel au
 * contrat. Le serveur envoie un lien à usage unique à ce courriel ; la réponse
 * est la même que le contrat existe ou non.
 */
@Component({
  selector: "app-portal-login",
  imports: [FormsModule, RouterLink],
  templateUrl: "./portal-login.html",
  styleUrl: "./portal-login.scss"
})
export class PortalLogin {
  private readonly portalApi = inject(PortalApiService);

  /** Avis affiché au-dessus du formulaire (environment.clientNotice). */
  readonly notice = environment.clientNotice.enabled ? environment.clientNotice : null;

  reference = "";
  email = "";
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  /** Message de confirmation une fois la demande envoyée (le formulaire laisse place au message). */
  readonly sent = signal<string | null>(null);

  async onSubmit(): Promise<void> {
    this.error.set(null);
    this.loading.set(true);
    try {
      const body: PortalLoginLinkRequest = { reference: this.reference.trim(), email: this.email.trim() };
      const result = await this.portalApi.post<PortalLoginLinkResponse>("login-link", body);
      this.sent.set(result.message);
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.loading.set(false);
    }
  }

  restart(): void {
    this.sent.set(null);
  }
}
