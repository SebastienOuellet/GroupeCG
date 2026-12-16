import { Routes } from "@angular/router";
import { authGuard, guestGuard } from "./core/auth/auth.guard";
import { roleGuard } from "./core/auth/role.guard";
import { homeGuard } from "./core/auth/home.guard";
import { portalGuard } from "./core/portal/portal.guard";

export const routes: Routes = [
  {
    path: "login",
    canMatch: [guestGuard],
    loadComponent: () => import("./pages/login/login").then((m) => m.Login)
  },
  {
    path: "desabonnement",
    loadComponent: () => import("./pages/public/unsubscribe/unsubscribe-page").then((m) => m.UnsubscribePage)
  },
  {
    path: "portail",
    loadComponent: () => import("./pages/public/portal/portal-login").then((m) => m.PortalLogin)
  },
  {
    path: "portail/connexion",
    loadComponent: () => import("./pages/public/portal/portal-link").then((m) => m.PortalLink)
  },
  {
    path: "portail/gestion",
    canMatch: [portalGuard],
    loadComponent: () => import("./pages/public/portal/portal-manage").then((m) => m.PortalManage)
  },
  {
    path: "acces-en-attente",
    canMatch: [authGuard],
    loadComponent: () => import("./pages/pending-access/pending-access").then((m) => m.PendingAccess)
  },
  {
    path: "operateur",
    canMatch: [authGuard, roleGuard("admin", "operator")],
    loadComponent: () => import("./pages/operator/my-routes/my-routes").then((m) => m.MyRoutes)
  },
  {
    path: "operateur/route/:id",
    canMatch: [authGuard, roleGuard("admin", "operator")],
    loadComponent: () => import("./pages/operator/route-run/route-run-page").then((m) => m.RouteRunPage)
  },
  {
    path: "",
    canMatch: [authGuard, homeGuard],
    loadComponent: () => import("./pages/admin/admin-shell/admin-shell").then((m) => m.AdminShell),
    children: [
      { path: "", pathMatch: "full", redirectTo: "clients" },
      {
        path: "clients",
        loadComponent: () => import("./pages/admin/clients/clients-list").then((m) => m.ClientsList)
      },
      {
        path: "clients/:id",
        loadComponent: () => import("./pages/admin/clients/client-detail").then((m) => m.ClientDetail)
      },
      {
        path: "contrats",
        loadComponent: () => import("./pages/admin/contracts/contracts-list").then((m) => m.ContractsList)
      },
      {
        path: "contrats/:id",
        loadComponent: () => import("./pages/admin/contracts/contract-detail").then((m) => m.ContractDetail)
      },
      {
        path: "routes",
        loadComponent: () => import("./pages/admin/routes/routes-list").then((m) => m.RoutesList)
      },
      {
        path: "routes/:id",
        loadComponent: () => import("./pages/admin/routes/route-detail").then((m) => m.RouteDetail),
        canDeactivate: [(page: { confirmLeave(): boolean | Promise<boolean> }) => page.confirmLeave()]
      },
      {
        path: "suivi",
        loadComponent: () => import("./pages/admin/tracking/live-tracking").then((m) => m.LiveTracking)
      },
      {
        path: "modeles",
        loadComponent: () => import("./pages/admin/templates/templates-list").then((m) => m.TemplatesList)
      },
      {
        path: "notifications",
        loadComponent: () => import("./pages/admin/notifications/notifications-page").then((m) => m.NotificationsPage)
      },
      {
        path: "notifications/:id",
        loadComponent: () => import("./pages/admin/notifications/batch-detail").then((m) => m.BatchDetail)
      },
      {
        path: "factures",
        loadComponent: () => import("./pages/admin/invoices/invoices-list").then((m) => m.InvoicesList)
      },
      {
        path: "factures/versements",
        loadComponent: () => import("./pages/admin/invoices/installments-followup").then((m) => m.InstallmentsFollowup)
      },
      {
        path: "factures/nouvelle",
        loadComponent: () => import("./pages/admin/invoices/service-invoice-new").then((m) => m.ServiceInvoiceNew)
      },
      {
        path: "factures/:id",
        loadComponent: () => import("./pages/admin/invoices/invoice-detail").then((m) => m.InvoiceDetail)
      },
      {
        path: "impayes",
        loadComponent: () => import("./pages/admin/collection/collection-list").then((m) => m.CollectionList)
      },
      {
        path: "parametres/rappels",
        loadComponent: () => import("./pages/admin/settings/reminders-settings").then((m) => m.RemindersSettings)
      },
      {
        path: "parametres",
        loadComponent: () => import("./pages/admin/settings/users-settings").then((m) => m.UsersSettings)
      },
      {
        path: "parametres/contrat",
        loadComponent: () => import("./pages/admin/settings/contract-settings").then((m) => m.ContractSettings)
      },
      {
        path: "parametres/versements",
        loadComponent: () => import("./pages/admin/settings/payments-settings").then((m) => m.PaymentsSettings)
      },
      {
        path: "parametres/taxes",
        loadComponent: () => import("./pages/admin/settings/taxes-settings").then((m) => m.TaxesSettings)
      },
      {
        path: "parametres/routes",
        loadComponent: () => import("./pages/admin/settings/routes-settings").then((m) => m.RoutesSettings)
      },
      {
        path: "parametres/vehicules",
        loadComponent: () => import("./pages/admin/settings/vehicles-settings").then((m) => m.VehiclesSettings)
      }
    ]
  },
  { path: "**", redirectTo: "" }
];
