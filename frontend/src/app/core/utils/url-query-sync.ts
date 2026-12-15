import { ActivatedRoute, Router } from "@angular/router";

/** Délai avant de réécrire l'URL, pour ne pas la remplacer à chaque touche. */
const SYNC_DELAY_MS = 300;

/**
 * Garde le texte d'une recherche dans l'URL (?q=…) : il est retrouvé au retour d'une fiche
 * (bouton Précédent). Utilise replaceUrl : l'historique n'a pas une entrée par touche.
 */
export class UrlQuerySync {
  private timer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly router: Router,
    private readonly route: ActivatedRoute,
    private readonly param = "q"
  ) {}

  initial(): string {
    return this.route.snapshot.queryParamMap.get(this.param) ?? "";
  }

  schedule(value: string): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(value), SYNC_DELAY_MS);
  }

  /** À attendre avant de quitter la page, sinon Précédent perd la recherche. */
  async flush(value: string): Promise<void> {
    clearTimeout(this.timer);
    const next = value.trim() || null;
    if (next === this.route.snapshot.queryParamMap.get(this.param)) return;
    await this.router.navigate([], { relativeTo: this.route, queryParams: { [this.param]: next }, replaceUrl: true });
  }
}
