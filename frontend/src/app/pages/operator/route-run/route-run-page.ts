import { Component, computed, DestroyRef, inject, OnInit, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { NgTemplateOutlet } from "@angular/common";
import { ActivatedRoute, Router } from "@angular/router";
import { RouteRunService } from "../../../core/services/route-run.service";
import { RouteModel } from "../../../core/models/domain.model";
import { RouteRun, RouteRunStop, RouteRunStopStatus } from "../../../core/models/route-run.model";
import { SurfaceBadge } from "../../../shared/surface-badge/surface-badge";
import { VehicleService } from "../../../core/services/vehicle.service";
import { PhoneGpsService } from "../../../core/services/phone-gps.service";
import { AvailableVehicle } from "../../../core/models/vehicle.model";
import { timeAgo } from "../../../core/utils/time-ago";
import { RunMap, RunMapPoint, RunMapStop, RunMapTractor } from "./run-map";
import { GpsStatusCard } from "./gps-status-card";
import { ConfirmDialogService } from "../../../core/services/confirm-dialog.service";

/** Rafraîchit la tournée (signal GPS, arrêts faits automatiquement) pendant qu'elle est ouverte. */
const REFRESH_MS = 15_000;
const VIEW_STORAGE_KEY = "gcg-operator-view";

type RunView = "list" | "map";

@Component({
  selector: "app-route-run-page",
  imports: [SurfaceBadge, FormsModule, RunMap, NgTemplateOutlet, GpsStatusCard],
  templateUrl: "./route-run-page.html",
  styleUrl: "./route-run-page.scss"
})
export class RouteRunPage implements OnInit {
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly routeParam = inject(ActivatedRoute);
  private readonly routeRunService = inject(RouteRunService);
  private readonly router = inject(Router);
  private readonly vehicleService = inject(VehicleService);
  readonly phoneGps = inject(PhoneGpsService);

  readonly route = signal<RouteModel | null>(null);
  readonly run = signal<RouteRun | null>(null);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);

  /** Tracteurs proposés au démarrage ; null = aucun (GPS du téléphone seulement). */
  readonly vehicles = signal<AvailableVehicle[]>([]);
  selectedVehicleId: number | null = null;
  /** Horloge des « il y a X s ». */
  readonly now = signal(Date.now());

  /** Rappel « Éviter les autoroutes » déjà vu pendant cette visite de la tournée. */
  private highwayReminderSeen = false;

  /** Premier arrêt encore à faire, dans l'ordre figé de la tournée. */
  readonly nextStopId = computed(() => this.run()?.Stops?.find((s) => s.Status === "pending")?.Id ?? null);

  /** Téléphone : liste OU carte (grand écran : les deux). Mémorisé sur l'appareil. */
  readonly view = signal<RunView>(readView());
  /** Départ et retour de la route (point d'attache ou dépôt). */
  readonly endpoint = signal<RunMapPoint | null>(null);
  /** Arrêt touché sur la carte ; null = le prochain arrêt. */
  readonly selectedStopId = signal<number | null>(null);

  readonly mapStops = computed<RunMapStop[]>(() =>
    (this.run()?.Stops ?? [])
      .filter((s) => s.Contract?.ServiceAddress?.Latitude != null && s.Contract?.ServiceAddress?.Longitude != null)
      .map((s) => ({
        id: s.Id,
        sequence: s.Sequence,
        status: s.Status,
        auto: s.DoneSource === "auto_gps",
        here: this.isHere(s),
        label: this.addressLabel(s),
        lat: Number(s.Contract!.ServiceAddress!.Latitude),
        lng: Number(s.Contract!.ServiceAddress!.Longitude)
      }))
  );

  /** Arrêts sans coordonnées : absents de la carte, signalés sous celle-ci. */
  readonly unmappedCount = computed(() => (this.run()?.Stops?.length ?? 0) - this.mapStops().length);

  /** Position la plus récente : ce téléphone (s'il envoie) ou la dernière reçue par le serveur. */
  readonly tractor = computed<RunMapTractor | null>(() => {
    const server = this.run()?.LastPosition ?? null;
    const phone = this.phoneGps.active() ? this.phoneGps.lastFix() : null;
    const serverAt = server ? new Date(server.recordedAt).getTime() : 0;
    const stale = this.signalIsStale();
    if (phone && phone.at.getTime() >= serverAt) return { lat: phone.lat, lng: phone.lng, heading: phone.heading, stale: false };
    return server ? { lat: server.latitude, lng: server.longitude, heading: server.heading, stale } : null;
  });

  /** Fiche sous la carte : l'arrêt touché, sinon le prochain. */
  readonly focusedStop = computed(() => {
    const stops = this.run()?.Stops ?? [];
    const id = this.selectedStopId() ?? this.nextStopId();
    return stops.find((s) => s.Id === id) ?? null;
  });

  private routeId!: number;

  constructor() {
    const timer = setInterval(() => {
      this.now.set(Date.now());
      if (this.run() && !this.busy() && !document.hidden && Date.now() - this.lastLoad >= REFRESH_MS) void this.load(false);
    }, 5000);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      // Quitter la page coupe le GPS du téléphone ; il reprend au retour sur la tournée
      this.phoneGps.stop();
    });
  }

  private lastLoad = 0;

  async ngOnInit(): Promise<void> {
    this.routeId = Number(this.routeParam.snapshot.paramMap.get("id"));
    await this.load();
  }

  async load(scroll = true): Promise<void> {
    this.lastLoad = Date.now();
    if (scroll) this.error.set(null);
    try {
      const { route, run, endpoint } = await this.routeRunService.getCurrentRun(this.routeId);
      this.route.set(route);
      this.run.set(run);
      const current = this.endpoint();
      // Même point : garder l'objet pour ne pas relancer le calcul du trajet sur la carte
      if (!endpoint) this.endpoint.set(null);
      else if (!current || current.lat !== endpoint.latitude || current.lng !== endpoint.longitude) {
        this.endpoint.set({ label: endpoint.label, lat: endpoint.latitude, lng: endpoint.longitude });
      }
      if (scroll) this.scrollToNext("auto");
      if (run) {
        if (!this.phoneGps.active() && this.phoneGps.wasEnabledFor(run.Id)) this.phoneGps.start(run.Id);
      } else if (scroll) {
        await this.loadVehicles(route.DefaultVehicleId ?? null);
      }
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  /** Tracteur proposé : celui de la route s'il est libre. */
  private async loadVehicles(defaultVehicleId: number | null): Promise<void> {
    try {
      const vehicles = await this.vehicleService.getAvailable();
      this.vehicles.set(vehicles);
      const preferred = vehicles.find((v) => v.Id === defaultVehicleId && !v.InUseByRoute);
      this.selectedVehicleId = preferred?.Id ?? null;
    } catch {
      this.vehicles.set([]); // sans liste, on démarre sans tracteur
    }
  }

  async startRoute(): Promise<void> {
    if (!(await this.confirmDialog.ask({ title: "Démarrer la tournée", message: "Un avis sera envoyé aux résidents de cette route.", confirmLabel: "Démarrer" }))) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const run = await this.routeRunService.start(this.routeId, this.vehicles().length > 0 ? this.selectedVehicleId : undefined);
      this.run.set(run);
      this.lastLoad = Date.now();
      this.scrollToNext("auto");
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }

  async setStopStatus(stop: RouteRunStop, status: RouteRunStopStatus): Promise<void> {
    this.error.set(null);
    try {
      const updated = await this.routeRunService.updateStop(stop.Id, status);
      const run = this.run();
      if (run?.Stops) {
        // La réponse n'inclut pas le contrat : on garde celui déjà chargé
        run.Stops = run.Stops.map((s) => (s.Id === updated.Id ? { ...s, ...updated, Contract: s.Contract } : s));
        this.run.set({ ...run });
        if (status !== "pending") {
          this.scrollToNext("smooth");
          // Sur la carte, la fiche passe d'elle-même au prochain arrêt
          if (this.selectedStopId() === stop.Id) this.selectedStopId.set(null);
        }
      }
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  async completeRoute(): Promise<void> {
    const run = this.run();
    if (!run) return;
    if (!(await this.confirmDialog.ask({ message: "Terminer la tournée ?", confirmLabel: "Terminer" }))) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.routeRunService.complete(run.Id);
      this.phoneGps.stop(true);
      await this.router.navigate(["/operateur"]);
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }

  private scrollToNext(behavior: ScrollBehavior): void {
    const id = this.nextStopId();
    if (id === null) return;
    // Après le rendu de la liste
    setTimeout(() => document.getElementById(`stop-${id}`)?.scrollIntoView({ behavior, block: "center" }));
  }

  /**
   * Lien Google Maps « itinéraire » : ouvre l'app GPS du téléphone, gratuit et sans clé.
   * Coordonnées si connues (pin corrigé = exact), sinon l'adresse en texte ; PlaceId en plus quand on l'a.
   */
  navigationUrl(stop: RouteRunStop): string | null {
    const a = stop.Contract?.ServiceAddress;
    if (!a) return null;
    const hasCoords = a.Latitude !== null && a.Latitude !== undefined && a.Longitude !== null && a.Longitude !== undefined;
    const destination = hasCoords ? `${Number(a.Latitude)},${Number(a.Longitude)}` : `${a.CivicNumber} ${a.Street}, ${a.City}, QC ${a.PostalCode}`;
    const params = new URLSearchParams({ api: "1", destination, travelmode: "driving" });
    // Un pin corrigé à la main prime : le place_id ramènerait l'adresse Google (souvent le bord du chemin)
    if (a.PlaceId && a.LocationSource !== "manual_pin") params.set("destination_place_id", a.PlaceId);
    return `https://www.google.com/maps/dir/?${params.toString()}`;
  }

  /**
   * « Naviguer » : le lien Google Maps ne permet pas d'imposer « Éviter les autoroutes ».
   * Au premier clic de la visite, rappel au chauffeur d'activer l'option dans son app
   * (tracteurs à neige interdits sur l'autoroute) avant d'ouvrir Google Maps.
   */
  async onNavigate(event: MouseEvent, url: string): Promise<void> {
    if (this.highwayReminderSeen) return; // lien normal
    event.preventDefault();
    const confirmed = await this.confirmDialog.ask({
      title: "Éviter les autoroutes",
      message: "Les tracteurs à neige n'ont pas le droit de circuler sur l'autoroute. Dans Google Maps, ouvrez les options d'itinéraire (menu ⋮ ou ⋯ de l'itinéraire) et activez « Éviter les autoroutes ». Le réglage reste ensuite sur ce téléphone.",
      confirmLabel: "C'est activé, ouvrir Google Maps",
      cancelLabel: "Annuler"
    });
    if (!confirmed) return;
    this.highwayReminderSeen = true;
    window.open(url, "_blank", "noopener");
  }

  setView(view: RunView): void {
    this.view.set(view);
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, view);
    } catch {
      /* stockage indisponible : le choix vaut pour cette visite */
    }
    if (view === "list") this.scrollToNext("auto");
  }

  selectStop(id: number): void {
    this.selectedStopId.set(id === this.nextStopId() ? null : id);
  }

  /** Tracteur dans l'entrée en ce moment (détecté par GPS, pas encore reparti). */
  isHere(stop: RouteRunStop): boolean {
    return stop.Status === "pending" && !!stop.ArrivedAt && !stop.DepartedAt;
  }

  clock(value: string | null): string {
    return value ? new Date(value).toLocaleTimeString("fr-CA", { hour: "2-digit", minute: "2-digit" }) : "";
  }

  togglePhoneGps(enabled: boolean): void {
    const run = this.run();
    if (!run) return;
    if (enabled) this.phoneGps.start(run.Id);
    else this.phoneGps.stop(true);
  }

  /** « il y a 12 s » du dernier signal reçu par le serveur (appareil du tracteur ou ce téléphone). */
  signalAgo(): string {
    return timeAgo(this.run()?.Signal?.lastPositionAt ?? null, this.now());
  }

  /** Muet si le serveur n'a rien reçu depuis 2 min, sauf si ce téléphone vient d'envoyer. */
  signalIsStale(): boolean {
    const sent = this.phoneGps.lastSentAt();
    if (this.phoneGps.active() && sent && this.now() - sent.getTime() < 120_000) return false;
    return this.run()?.Signal?.isStale ?? true;
  }

  phoneFixAgo(): string {
    return timeAgo(this.phoneGps.lastFixAt(), this.now());
  }

  back(): void {
    this.router.navigate(["/operateur"]);
  }

  addressLabel(stop: RouteRunStop): string {
    const address = stop.Contract?.ServiceAddress;
    return address ? `${address.CivicNumber} ${address.Street}` : "—";
  }

  clientLabel(stop: RouteRunStop): string {
    const client = stop.Contract?.Client;
    if (!client) return "—";
    const person = [client.FirstName, client.LastName].filter(Boolean).join(" ");
    return client.CompanyName || person || `#${client.ClientNumber}`;
  }

  get doneCount(): number {
    return (this.run()?.Stops ?? []).filter((s) => s.Status !== "pending").length;
  }

  get totalCount(): number {
    return this.run()?.Stops?.length ?? 0;
  }
}

function readView(): RunView {
  try {
    return localStorage.getItem(VIEW_STORAGE_KEY) === "map" ? "map" : "list";
  } catch {
    return "list";
  }
}
