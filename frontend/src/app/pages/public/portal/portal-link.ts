import { Component, inject, OnInit, signal } from "@angular/core";
import { Router, RouterLink } from "@angular/router";
import { PortalApiService } from "../../../core/portal/portal-api.service";
import { PortalSessionService } from "../../../core/portal/portal-session.service";
import { PortalLoginResponse } from "../../../core/models/portal.model";

/**
 * Connexion à l'espace client, étape 2 : page ouverte par le lien du courriel
 * (`/portail/connexion#jeton=…`). Le jeton est retiré de l'adresse aussitôt lu.
 * Le client confirme d'un clic : les filtres anti-hameçonnage des messageries
 * qui « ouvrent » les liens ne consomment donc pas le lien à sa place.
 */
@Component({
  selector: "app-portal-link",
  imports: [RouterLink],
  template: `
    <div class="portal-page">
      <div class="portal-card">
        <img class="portal-card__logo" src="images/logo.svg" alt="Groupe CG Déneigement" />
        <h1>Espace client</h1>

        @if (token) {
          @if (error()) {
            <p class="portal-card__error">{{ error() }}</p>
            <a class="btn-primary portal-card__link-btn" routerLink="/portail">Demander un nouveau lien</a>
          } @else {
            <p class="portal-card__hint">Votre lien est valide. Cliquez pour ouvrir votre contrat.</p>
            <button type="button" class="btn-primary" [disabled]="loading()" (click)="confirm()">
              {{ loading() ? "Connexion..." : "Accéder à mon contrat" }}
            </button>
          }
        } @else {
          <p class="portal-card__error">Ce lien de connexion est incomplet. Copiez le lien au complet depuis le courriel, ou demandez-en un nouveau.</p>
          <a class="btn-primary portal-card__link-btn" routerLink="/portail">Demander un nouveau lien</a>
        }
      </div>
    </div>
  `,
  styleUrl: "./portal-login.scss"
})
export class PortalLink implements OnInit {
  private readonly portalApi = inject(PortalApiService);
  private readonly session = inject(PortalSessionService);
  private readonly router = inject(Router);

  token: string | null = null;
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  ngOnInit(): void {
    const fragment = window.location.hash.replace(/^#/, "");
    this.token = new URLSearchParams(fragment).get("jeton");
    if (this.token) {
      history.replaceState(history.state, "", window.location.pathname);
    }
  }

  async confirm(): Promise<void> {
    if (!this.token) return;
    this.error.set(null);
    this.loading.set(true);
    try {
      const result = await this.portalApi.post<PortalLoginResponse>("login-link/verify", { token: this.token });
      this.session.setToken(result.token);
      await this.router.navigate(["/portail/gestion"]);
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.loading.set(false);
    }
  }
}
