import { Component, contentChild, input, model, output, signal, TemplateRef } from "@angular/core";
import { NgTemplateOutlet } from "@angular/common";

/**
 * Champ de recherche avec suggestions pendant la frappe (listes Clients, Contrats…).
 * La page filtre elle-même et fournit `suggestions` ; ce composant gère la liste déroulante,
 * le clavier (↑ ↓ Entrée Échap) et l'accessibilité. Gabarit d'une option :
 *   <app-search-suggest [(query)]="..." [suggestions]="..." (picked)="open($event)">
 *     <ng-template let-item>…</ng-template>
 *   </app-search-suggest>
 */
@Component({
  selector: "app-search-suggest",
  imports: [NgTemplateOutlet],
  templateUrl: "./search-suggest.html",
  styleUrl: "./search-suggest.scss"
})
export class SearchSuggest<T> {
  readonly query = model("");
  readonly suggestions = input.required<T[]>();
  /** Résultats non affichés dans la liste (ils restent visibles dans le tableau). */
  readonly moreCount = input(0);
  /** Choisi par Entrée quand aucune suggestion n'est surlignée (ex. le seul résultat). */
  readonly fallback = input<T | null>(null);
  readonly placeholder = input("Rechercher...");
  readonly inputId = input("search-suggest");
  readonly picked = output<T>();

  readonly optionTemplate = contentChild.required(TemplateRef<{ $implicit: T }>);
  readonly open = signal(false);
  /** -1 : aucune suggestion surlignée. */
  readonly activeIndex = signal(-1);

  showList(): boolean {
    return this.open() && this.query().trim().length > 0;
  }

  optionId(index: number): string {
    return `${this.inputId()}-opt-${index}`;
  }

  onInput(value: string): void {
    this.query.set(value);
    this.activeIndex.set(-1);
    this.open.set(true);
  }

  onKeydown(event: KeyboardEvent): void {
    const last = this.suggestions().length - 1;
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        this.open.set(true);
        this.activeIndex.update((index) => Math.min(index + 1, last));
        break;
      case "ArrowUp":
        event.preventDefault();
        this.activeIndex.update((index) => Math.max(index - 1, -1));
        break;
      case "Enter": {
        event.preventDefault();
        const item = (this.showList() ? this.suggestions()[this.activeIndex()] : undefined) ?? this.fallback();
        if (item) this.pick(item);
        else this.open.set(false);
        break;
      }
      case "Escape":
        // 1er Échap ferme la liste, le 2e vide la recherche.
        event.preventDefault();
        if (this.showList()) this.open.set(false);
        else this.onInput("");
        break;
    }
  }

  /** mousedown (et non click) : s'exécute avant le blur du champ qui fermerait la liste. */
  onOptionMouseDown(event: MouseEvent, item: T): void {
    event.preventDefault();
    this.pick(item);
  }

  private pick(item: T): void {
    this.open.set(false);
    this.picked.emit(item);
  }
}
