# GroupeCG — résumé de reprise

> Dernière mise à jour : 2026-12-16 (nouvelles normes graphiques, historique et motif d'annulation des contrats, impayés, versements des factures de service). **Point d'entrée unique pour reprendre le projet sur n'importe quel PC ou dans un nouveau chat Claude.** Lire ce fichier, puis le plan pertinent (voir « Documents du repo »).

## Repo
https://github.com/SebastienOuellet/GroupeCG (branche `main`)

## Documents du repo (tous à la racine)
| Fichier | Rôle |
|---|---|
| `RESUME-REPRISE.md` | Ce fichier : état actuel, démarrage, reste à faire, règles de travail |
| `PLAN-ORIGINAL.md` | Plan initial (phases 1-5), **entièrement implémenté** — référence du modèle de données et des décisions |
| `PLAN-ROUTES-GOOGLE.md` | Chantier en cours : optimisation des routes avec Google Route Optimization API — **R1 (ordre des arrêts) livrée**, R0/R2+ à faire |
| `PLAN-GPS-TRACTEURS.md` | Chantier en cours sur la branche **`GPS`** : géolocalisation des tracteurs — **V1 livrée (G1 positions et `/suivi`, G2 « Fait » automatique et carte du trajet opérateur, G3 suivi dans le portail client)**, G4+ et journal de passage à faire |

Ces fichiers sont aussi copiés dans les docs du projet claude.ai « GroupeCG ». **Le repo fait foi** : en cas d'écart, c'est la version sur `main` qui est la bonne.

## État du code

### Plan initial : les 5 phases sont TERMINÉES et poussées
1. `db00e0a` — Fondations du domaine (clients, contrats, adresses, routes, locataires)
2. `b4b3661` — Moteur de notifications + conformité Loi 25/LCAP
3. `f469f6c` — Portail public libre-service
4. `a377a54` — Facturation simple + rappels automatiques
5. `79e7210` — Vue opérateur mobile

Chaque phase a été vérifiée par script (13 à 25 tests métier par phase, tous passés) + build Angular propre.

### Ajouts après le plan initial (26-27 septembre)
- `efe92dd` — Gestion des utilisateurs par l'admin : création, rôles, mots de passe, assignation des opérateurs
- `92fd1fd` / `4aefbe5` — Création rapide de client et d'adresse + **recherche de client** dans le formulaire de contrat (réglé : la liste déroulante qui affichait tous les clients)
- `c578273` / `0110ed8` — Interface admin et portail responsive (téléphone en cabine), barre latérale réductible
- `7e799fc` — Adresses de service : **recherche Google (Places autocomplete)**, vue Street View de l'entrée, type d'entrée (`DrivewaySurface`), `Latitude`/`Longitude` enregistrées
- `62852ae` — Contrats multi-éléments (`ContractItems`), contrat faisant office de facture, factures de service, taxes
- `2c6a829` / `4515577` — Envoi du contrat au client : aperçu PDF, courriel, téléchargement ; conditions du contrat papier dans le PDF
- `b5153a8` / `7cad038` — Conditions du contrat modifiables par l'admin (Paramètres › Contrat, table `Settings`) + aperçu d'un contrat d'exemple
- `53baf82` / `a63bbe0` — Locataires gérés depuis la fiche client, respect des désinscriptions, validation courriel/téléphone, logo dans le PDF

### Routes — phase R1 : ordre des arrêts (28 septembre)
- `da771fc` — Backend : `Contracts.RouteSequence`, `RouteRunStops.Sequence` figée au démarrage, `PUT /route/:id/sequence` (admin), dépôt `Settings.route_depot`, point d'attache `Routes.BaseLocation`, `ServiceAddresses.PlaceId/LocationSource/LocationUpdatedAt`
- `7b3342b` — Frontend : page `/routes/:id` (glisser-déposer + position directe, carte, point d'attache, correction des pins), Paramètres › Routes (dépôt), vue opérateur ordonnée avec « Prochain arrêt » et « Naviguer »
- `0184748` — Script de données de test `backend/scripts/seed-test-route.js` (20 clients fictifs, secteur Boisjoli, `--reset` / `--remove`)

### Routes — phase R2 : optimiseur (28 septembre)
- `ba8dc31` — Backend : `src/routing/` (optimiseur local 2-opt/Or-opt par défaut, Google Route Optimization prêt), `POST /route/:id/optimize` et `/optimize/apply`
- Frontend : bouton « ⚡ Optimiser » sur `/routes/:id`, aperçu avant/après (gain %, ancien tracé en pointillé), « Appliquer la proposition »
- Tourne **sans Google** (`ROUTE_OPTIMIZATION_DRY_RUN=true` par défaut). Pour Google : phase R0 puis `backend/googleConfig/README.md`.

- Session admin/opérateur : token Firebase obtenu frais à chaque requête (`AuthStore.getIdToken`, `onIdTokenChanged`), 401 → token forcé et requête rejouée une fois, 401 persistant → déconnexion et `/login`. Plus de « Token d'authentification invalide ou expiré » après 1 h ou une mise en veille.

### Routes — trajet routier et phase R3 (28 septembre)
- `d9a7bc1` — Trajet routier réel (Google Routes API) sur la carte 🚜 en plus du vol d'oiseau 🐦, km et minutes de route, comparaison sur les deux mesures dans l'aperçu d'optimisation
- `6585e62` — R3 backend : réglages de l'optimiseur (durées par revêtement, facteur par taille d'entrée, heure de départ), `ServiceAddresses.DrivewaySize`, `globalStartTime` Google, `UnplacedCount` dans la liste des routes
- R3 frontend : Paramètres › Routes (durées), taille d'entrée dans la fiche adresse, colonne « Ordre de passage » dans la liste, heure de retour estimée sur la page de la route
- Optimisation Google validée par Sébastien dans son navigateur (compte de service en place, `ROUTE_OPTIMIZATION_DRY_RUN=false` sur son poste).

- ⚠️ **Migrations `20260928100001-route-sequence` et `20260928100002-add-DrivewaySize-to-ServiceAddresses` à exécuter sur la DB DigitalOcean** (`npm run migrate`) si ce n'est pas déjà fait — sans elles, les tournées et les adresses plantent (colonnes absentes).

### Géolocalisation des tracteurs (28 septembre, branche `GPS` fusionnée dans `main`)
- `d9ecc8e` / `704d63b` — G1 : véhicules et jetons d'appareil (Paramètres › Véhicules), réception OsmAnd (Traccar Client, ESP32), GPS du téléphone en repli, page `/suivi`, choix du tracteur au démarrage, purge nocturne des positions (Loi 25 : rien n'est gardé hors tournée)
- `925049b` / `5bc2c62` — G2 : arrivées/départs par géorepérage, « Fait » automatique, durées réelles par arrêt ; carte du trajet dans la vue opérateur (bascule Liste / Carte)
- `f7f3d69` — G3 : suivi du tracteur dans le portail client (« il reste X arrêts », « déneigée à … »)
- ⚠️ Migrations `20260928300001-gps-vehicles-positions` et `20260928300002-gps-stop-arrivals` à exécuter sur la DB DigitalOcean (`npm run migrate`).

### Préparation de la prod (17 octobre)
- URLs de prod : frontend **https://notifications.deneigementgroupecg.ca**, backend App Platform **https://deneigement-be-app-ccytc.ondigitalocean.app** (`apiUrl` dans `environment.ts`).
- `trust proxy` Express (variable `TRUST_PROXY`, `1` par défaut) : derrière App Platform/ngrok, `req.protocol` valait `http` → toutes les signatures Twilio étaient rejetées (403, STOP jamais enregistrés), et `req.ip` était l'IP du proxy → rate limit partagé par tous les clients. Vérifié par script (requête signée https derrière proxy : 403 avant, 204 après ; rate limit par IP client).
- CORS restreint au frontend (`CORS_ORIGINS`) : un autre site ne peut plus appeler l'API depuis le navigateur d'un utilisateur. Postman, curl, Twilio et Traccar ne sont pas touchés (pas d'en-tête `Origin`). En prod, définir `NODE_ENV=production` pour retirer `localhost:4200` ; ajouter l'URL d'une préversion ou de ngrok à `CORS_ORIGINS` si on y sert le frontend. Vérifié dans Chromium : appel bloqué depuis une autre origine, accepté depuis le frontend.
- Racine du domaine pour un visiteur non connecté → `/portail` (espace client) au lieu de `/login`. Les pages internes (`/clients`, `/routes/5`…) gardent `/login?returnUrl=…`. Lien discret « Accès employés » sur le portail.
- Avis aux clients : `clientNotice` dans `frontend/src/environments/environment*.ts` (`enabled`, `title`, `message`). Activé, un encadré s'affiche au-dessus du formulaire de `/portail`, qui reste utilisable. **Actif en prod** (« À venir ») tant que l'app n'est pas en service, inactif en dev. Rebuild + redéploiement pour changer.
- `backend/scripts/reset-data.js` : remise à zéro des données d'exploitation avant la mise en service (clients, contrats, factures, tournées, GPS, notifications, routes sauf `--keep-routes`). Garde utilisateurs, paramètres, modèles, véhicules et liste STOP. Aperçu par défaut, `--confirm=<DB_NAME>` pour effacer. **Sauvegarde DigitalOcean avant, et ne plus jamais le lancer sur la base de prod après la mise en service.**
- Comptes de service en variables d'environnement (les JSON de `firebaseConfig/` et `googleConfig/` ne sont pas déployés) : `FIREBASE_SERVICE_ACCOUNT_JSON` et `GOOGLE_ROUTE_OPTIMIZATION_CREDENTIALS_JSON`, en base64 ou JSON brut, prioritaires sur les fichiers. Sans compte Firebase, les routes authentifiées répondent maintenant 500 « Firebase n'est pas configuré » au lieu d'un trompeur 401 « Token invalide ou expiré ».

### Facturation (15 décembre)
- Paramètres › Taxes : numéros de TPS et de TVQ saisis dans l'app (clé `Settings.tax_numbers`, format vérifié et normalisé `123456789 RT0001` / `1234567890 TQ0001`), imprimés dans l'en-tête du contrat PDF et affichés sur la fiche facture. Tant que rien n'est enregistré, les valeurs `COMPANY_TPS_NUMBER` / `COMPANY_TVQ_NUMBER` de la .env servent de défaut.
- Liste des contrats : colonne « Facture » avec icône (Envoyée, Payée, En retard, Brouillon, Aucune) ; survol = numéro et dates.
- `backend/scripts/send-contract-invoices.js` : crée au besoin puis marque « envoyées » les factures de tous les contrats actifs, sans courriel. Aperçu par défaut, `--confirm` pour appliquer, `--season=2026`, `--due=AAAA-MM-JJ` (défaut 30 jours). Relançable sans doublon.

### Versements (16 décembre)
- Paiement en plusieurs versements : table `ContractInstallments` (date, part en %, `PaidAt`/`PaidAmount` figés à la réception). Le contrat garde **un seul** paiement (Invoice) ; son échéance suit le prochain versement non payé, donc « en retard » (cron), la liste des contrats et la page Factures marchent sans changement. Dernier versement reçu → paiement « payé ».
- Paramètres › Versements : calendrier par défaut (mois, jour, %), clé `Settings.payment_schedule` ; défaut du code : 50 % le 15 octobre, 50 % le 15 janvier. Liste vide = paiement unique. Copié sur chaque nouveau contrat et au roulement de saison ; les dates déjà passées à la création sont regroupées à la date du jour.
- Fiche contrat › Paiement › Versements : modifier dates et parts (un versement reçu ne se modifie plus), « Marquer reçu » / « Annuler la réception ». « Marquer payé » reçoit tous les versements restants. Montant d'un versement = sa part du total, l'écart (montant corrigé après un versement) est réparti sur les versements restants.
- PDF et courriel du contrat : un versement par ligne (montant et date) ; la clause A.1 liste les versements.
- Contrats existants : aucun versement (paiement unique) tant qu'on n'en ajoute pas sur la fiche.
- ⚠️ Migration `20261216100001-contract-installments` à exécuter sur la DB DigitalOcean (`npm run migrate`).

### Modifier un contrat ou une facture déjà envoyé (16 décembre)
- Décision de Sébastien : un contrat ou une facture envoyé se **corrige sous le même numéro** (remplace l'ancienne règle « on l'annule et on la recrée »). Payé ou annulé = plus modifiable.
- Fiche contrat : modifier les éléments d'un contrat envoyé → « Mettre à jour le montant » corrige le paiement en cours (même N°, date d'envoi et conditions figées conservées ; versements reçus figés, l'écart va aux versements restants). Après tout enregistrement qui change quelque chose (formulaire ou calendrier des versements), l'app demande « Renvoyer le contrat au client ? » (ConfirmDialogService) → renvoi par courriel du PDF à jour. Sans courriel au dossier : message pour remettre le PDF.
- Fiche facture de service envoyée : lignes et échéance modifiables (même N°) ; l'échéance recalcule « en retard » / « envoyée ». Pas d'envoi par courriel des factures de service (n'existe pas encore).
- Backend : `INVOICE_EDITABLE_STATUSES`, `invoiceService.refreshFromContract` (remplace `refreshDraftFromContract`). `invoiceAction: "replace"` reste dans l'API mais l'interface ne le propose plus. Aucune migration.

### Historique des modifications et motif d'annulation (16 décembre)
- Table `ChangeHistories` (append-only, composant `history/`) : chaque action sur un contrat ou une facture ajoute une ligne avec l'auteur (`UserId` + nom figé ; « Système » pour les scripts), la date, un résumé, les champs modifiés avant/après (`Changes` JSONB) et le motif éventuel. Tracé : création (y compris roulement de saison), modification (statut, route, dates, consignes, éléments, sous-total, versements, montant à payer), annulation, réactivation, suppression, envoi/renvoi par courriel, marqué envoyé, versement reçu / réception annulée, paiement, factures de service (création, modification, annulation). Les lignes survivent à la suppression d'un contrat (FK remises à null).
- `GET /api/history?contractId=` ou `?invoiceId=` (admin). Carte « Historique des modifications » sur la fiche contrat et la fiche facture (`shared/change-history`).
- Annulation d'un contrat : motif obligatoire (`CANCELLATION_REASON` : non-paiement, demande du client, déménagement/vente, insatisfaction, erreur de saisie, autre ; précisions obligatoires pour « Autre »). Colonnes `Contracts.CancellationReasonCode`, `CancellationReason`, `CancelledAt`, `CancelledByUserId`, affichées dans le résumé de la fiche. Même règle pour un passage à « annulé » par `PUT /contract/:id` ; l'option « Annulé » n'est plus dans le formulaire (bouton « Annuler le contrat »). Réactiver efface le motif du contrat (il reste dans l'historique).
- ⚠️ Migration `20261216110001-change-history-and-cancellation-reason` à exécuter sur la DB DigitalOcean (`npm run migrate`). Les contrats annulés avant n'ont pas de motif (« Motif non indiqué »), et l'historique commence à la mise en service de cette version.

### Impayés (16 décembre)
- « En souffrance » = paiement en retard (Invoice `overdue`, cron de 6 h : un versement ou le paiement unique a dépassé son échéance). Le libellé « En retard » des paiements devient « En souffrance ».
- Page **Impayés** (`/impayes`, menu) : contrats en souffrance ou au service suspendu, montant échu, jours de retard, rappels envoyés, bouton « Rappel ». API `src/components/collection/` (`/api/collection`).
- Rappel de paiement par courriel (`documents/paymentReminderEmail.js`, même fournisseur que l'envoi du contrat, `CONTRACT_EMAIL_DRY_RUN` respecté) : à la main depuis Impayés ou la fiche contrat › « Impayé et service ».
- Rappels automatiques **désactivés par défaut** (décision de Sébastien) : Paramètres › Rappels (`Settings.payment_reminders` : activer, 1er rappel N jours après l'échéance, puis tous les N jours, max N par échéance). Tâche quotidienne 9 h. Compteur par échéance (`Invoices.ReminderCount/LastReminderAt/ReminderDueDate`), remis à zéro au versement suivant.
- Suspendre le service (fiche contrat, motif obligatoire) : le contrat reste actif et dû, l'adresse est sautée par les tournées et exclue des avis de route ; option « retirer de la route » (route mémorisée dans `SuspendedFromRouteId`, remise « à placer » à la reprise). Badge « Suspendu » sur la page de la route. `PUT /contract/:id` ne touche pas ces champs.
- ⚠️ Migration `20261216300001-overdue-collection` à exécuter sur la DB DigitalOcean (`npm run migrate`).

### Versements des factures de service et suivi des versements (16 décembre)
- Une facture de service peut se payer en versements, comme un contrat : fiche facture › Versements (même composant `contract-installments`, mode facture). Les versements sont dans la même table `ContractInstallments`, rattachés par `InvoiceId` au lieu de `ContractId` (exactement un des deux, contrainte CHECK). Échéance = prochain versement non payé (la saisie d'échéance disparaît), « en souffrance » via le cron, « Marquer reçu » / « Annuler la réception », « Marquer payée » reçoit le reste. API : `PUT /invoice/:id` avec `installments`, `POST|DELETE /invoice/:id/installments/:installmentId/paid`.
- Page Factures › bouton « Suivi des versements » (pastille = nombre en retard) → `/factures/versements` : tous les versements à recevoir (contrats et factures de service émis ; un paiement sans versement = une ligne), filtres En retard / 30 prochains jours / Tous à venir, téléphone et courriel cliquables, ligne → fiche. API `GET /invoice/installments`.
- Page Factures : « Encaissé » compte aussi les versements reçus sur les factures pas encore payées en entier, et « À recevoir » les déduit (`ReceivedAmount` sur chaque facture de `GET /invoice`) ; colonnes « Reçu » et « Solde » dans l'export CSV.
- ⚠️ Migration `20261216300002-invoice-installments` à exécuter sur la DB DigitalOcean (`npm run migrate`).

### Nouvelles normes graphiques (16 décembre)
- Cahier de normes Groupe CG Déneigement (déc. 2026) : bleu nuit `#001a70`, gris acier `#888b8d`, police **Poppins**. Logos officiels convertis des PDF vectoriels : `frontend/public/images/` (SVG, voir son README) et `backend/assets/brand/` (PNG pour le PDF et les courriels). Polices Poppins (OFL) dans `backend/assets/fonts/` pour le PDF ; côté app via `@fontsource/poppins` (faire `npm install` dans `frontend`).
- Contrat/facture PDF : logo complet en en-tête, bandeau bleu nuit souligné de gris acier, Poppins intégrée. `COMPANY_LOGO_PATH` pointe maintenant par défaut sur `backend/assets/brand/logo.png` (l'ancien défaut visait le dossier du frontend, absent du serveur : le logo manquait sur les PDF).
- Courriels : gabarit commun `src/notifications/emailLayout.js` (bandeau avec logo joint en ligne `cid:`, résumé, bouton, pied avec coordonnées). Expéditeur « Groupe CG Déneigement » (`EMAIL_FROM_NAME`), réponses vers `EMAIL_REPLY_TO` (défaut `COMPANY_EMAIL`).

### Liste des clients triable et filtrable (16 décembre)
- Page Clients : clic sur un en-tête = tri (▲/▼), ligne de filtres sous les en-têtes (numéro, nom, courriel, téléphone par chiffres, Contrat, Statut). Statut « Actifs » par défaut ; « Inactifs » / « Tous » montrent les clients désactivés (la liste charge maintenant `includeInactive=true`). Tri et filtres gardés pour la session (`sessionStorage`), la recherche reste dans `?q=`.
- Colonne « Contrat » : « Actif · 2026-2027 » (saison la plus récente des contrats `active`) ou « Aucun ». `GET /client` renvoie `ActiveContractCount` et `ActiveContractSeason` (sous-requêtes, aucune migration).
- Sur téléphone, l'en-tête du tableau est masqué : pas de tri ni de filtres de colonnes, la recherche reste.

### Connexion sécurisée du portail client (16 décembre)
- `/portail` ne se connecte plus avec référence + numéro de contrat (tous deux imprimés sur le contrat, faciles à deviner). Le client entre son **numéro de référence et le courriel inscrit au contrat** ; si les deux correspondent (casse et espaces ignorés), un **lien à usage unique valide 15 minutes** part par courriel avec notre gabarit (pas les courriels Firebase, pas de compte client Firebase). Réponse identique que le contrat existe ou non, envoi non attendu (aucun écart de temps révélateur).
- Lien `/portail/connexion#jeton=…` : jeton dans le fragment (jamais dans les journaux du serveur web ni le Referer), retiré de l'adresse aussitôt lu ; le client clique « Accéder à mon contrat » pour le consommer (les filtres anti-hameçonnage qui ouvrent les liens ne le brûlent pas). Consommation atomique : deux clics simultanés n'ouvrent qu'une session. Ensuite, même session HMAC de 30 min qu'avant.
- Table `PortalLoginLinks` (empreinte SHA-256 du jeton seulement, courriel, IP de demande et d'utilisation, purge après 30 jours) : sert aussi de preuve de possession du courriel pour la future signature du contrat dans l'app. Au plus 3 liens par contrat / 15 min, en plus du rate limit IP (10 / 15 min, partagé entre demande et validation).
- ⚠️ Migration `20261216400001-portal-login-links` à exécuter sur la DB DigitalOcean (`npm run migrate`). `PUBLIC_BASE_URL` doit être l'URL du frontend (lien du courriel). Les courriels partent par le fournisseur transactionnel (SMTP2GO dès qu'il est configuré, sinon journalisés seulement).

Détails complets : `git log` (messages de commit en français, avec le pourquoi).

## Pour redémarrer sur un autre PC
```bash
git clone https://github.com/SebastienOuellet/GroupeCG.git
cd GroupeCG/backend && npm install
cd ../frontend && npm install
```
Si le repo est déjà cloné : `git pull` sur `main` **avant toute chose**.

**Fichiers à recréer manuellement (non versionnés) :**
- `backend/.env` — liste complète des variables dans `backend/src/config/default.js`. Contient : connexion DB PostgreSQL DigitalOcean (`DB_*`), `FIREBASE_CREDENTIAL_FILE`, SMTP2GO (`SMTPGO_*`, `NO_REPLY_EMAIL`, facultatifs `EMAIL_FROM_NAME` et `EMAIL_REPLY_TO`), `NOTIFICATIONS_DRY_RUN=true` (garder `true` tant que Twilio n'est pas configuré), `CONTRACT_EMAIL_DRY_RUN`, `PUBLIC_BASE_URL`, `UNSUBSCRIBE_SECRET`, `PORTAL_TOKEN_SECRET`, `RENEWAL_REMINDER_DAYS=45`, `TWILIO_VALIDATE_SIGNATURE=false` (dev seulement), `TRUST_PROXY` (optionnel, `1` par défaut ; `false` si le backend est exposé sans proxy), `CORS_ORIGINS` (optionnel, liste séparée par des virgules ; défaut = origine de `PUBLIC_BASE_URL`, plus `localhost:4200` hors production), infos entreprise pour le PDF (`COMPANY_*`, numéros TPS/TVQ).
- `backend/firebaseConfig/<fichier>.json` — service account Firebase (voir `backend/firebaseConfig/README.md`). En prod : variable `FIREBASE_SERVICE_ACCOUNT_JSON` (base64) à la place du fichier.
- `frontend/public/images/logo.png` — le logo Groupe CG (si absent après clone).
- Config Firebase web et `googleMapsApiKey` dans `frontend/src/environments/environment*.ts` : fichiers versionnés (clés web publiques par nature). **La clé Google Maps doit rester restreinte par référent HTTP** dans la console Google Cloud.

**Démarrage :**
```bash
cd backend && npm run dev     # port 5011, nodemon
cd frontend && npm start      # port 4200
```
Migrations : `npm run migrate` dans `backend/` (la DB DigitalOcean est partagée entre les PC — voir les règles plus bas).

## Reste à faire

### Prochaines étapes, dans l'ordre (décidé le 28 septembre)
La neige arrive en novembre : la mise en production passe avant toute nouvelle fonctionnalité.
1. **Valider GPS sur le terrain** (1 soirée + un tour en voiture) : `npm run migrate` sur la DB DigitalOcean (migrations `20260928300001` et `20260928300002`), Traccar Client dans un véhicule (via ngrok en attendant la prod), 3-4 adresses de la route test ; ajuster rayon / durée minimale (Paramètres › Véhicules) si les « Fait » automatiques se déclenchent mal.
2. **Déploiement** (2-3 soirées) — le gros morceau manquant. DB DigitalOcean déjà en place ; héberger backend + frontend (App Platform ou Droplet Docker), domaine en HTTPS (remplace ngrok pour Traccar Client et pour le GPS du téléphone), secrets en variables d'environnement, Google : vrai Map ID (`googleMapsMapId`), clés restreintes au domaine de prod, Routes API permise, alerte de budget + quota (Route Optimization, Routes API). À décider : nom de domaine, App Platform ou Droplet.
3. **Twilio en vrai** (1 soirée) : compte + numéro canadien (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_MESSAGING_SERVICE_SID`), `NOTIFICATIONS_DRY_RUN=false`, webhook STOP vers `https://deneigement-be-app-ccytc.ondigitalocean.app/api/webhook/twilio/sms` avec `TWILIO_VALIDATE_SIGNATURE=true` (l'URL configurée chez Twilio doit être exactement celle que le backend reçoit, sinon la signature échoue), `NODE_URL` = URL du backend (callback de statut), `PUBLIC_BASE_URL=https://notifications.deneigementgroupecg.ca` (liens de désinscription et du portail), envoi test à soi-même avant le premier avis de départ.
4. **Journal de passage** (2 soirées), avant les premières plaintes « vous n'êtes pas passés » : événements append-only par arrêt, historique dans la fiche du contrat (détail dans `PLAN-GPS-TRACTEURS.md`). Aujourd'hui, « Annuler » efface les heures GPS et les positions brutes sont purgées après 30 jours.

### Plus tard, selon les besoins
- **G4 — calibration des durées** : quand il y aura quelques tempêtes de données (≈ 20 passages par type d'entrée). Médianes réelles par revêtement × taille, bouton « Appliquer », trajet réel vs estimé. Prérequis au SMS « on arrive dans 15-20 min ».
- **SMS « 15 min avant »** : après G4, optionnel par client (volume de SMS par tempête).
- **G5 — ESP32 cellulaire** dans les tracteurs (même protocole OsmAnd, aucun code serveur de plus).
- **G6 — connecteur FieldOps** pour le tracteur Case (mesurer d'abord la fréquence des positions de l'API CNH).
- **Portail** : prolonger la session (30 min aujourd'hui) pendant une tournée en cours, si des clients suivent le tracteur plus longtemps.
- **Routes** : heures limites (`ServiceDeadline` → `timeWindows`) pour commerces/garderies.

### Déjà fait, à valider dans le navigateur
- Routes (`PLAN-ROUTES-GOOGLE.md`) : page de la route (trajet 🚜, heure de retour), Paramètres › Routes (durées), taille d'entrée, « Naviguer » sur téléphone. R4, R5 et la purge serveur des coordonnées Google ont été **abandonnés** (décision du 28 septembre).
- GPS (`PLAN-GPS-TRACTEURS.md`, V1 = G1 + G2 + G3) : carte Google de `/suivi`, carte et trajet de la vue opérateur, carte du portail (aucune n'a pu être testée depuis le poste de Claude, Google y est bloqué).
- Parcours opérateur complet avec un compte Firebase `operator` (démarrer, cocher, terminer).
- Dette technique : rien d'urgent, lint backend propre, pas de TODO connu.

## Travailler sur deux PC / deux chats en même temps
Les deux postes partagent **le même repo `main` et la même base de données DigitalOcean**. Règles pour ne pas se marcher dessus :

1. **`git pull` avant de commencer, `git pull --rebase` avant chaque push.** Petits commits, poussés souvent.
2. **Un chantier par poste.** Ex. PC A = phase R1 des routes ; PC B = Twilio / déploiement / corrections UI. Éviter que les deux touchent les mêmes fichiers (`contract.service.js`, `routeRun.service.js`, `app.routes.ts`, `Routes.js`).
3. **Migrations = zone à risque (DB partagée).**
   - Nommer avec la date du jour et un suffixe propre au poste pour éviter les collisions de nom : `20260928100001-...` sur un PC, `20260928200001-...` sur l'autre.
   - Pousser la migration **tout de suite** après l'avoir exécutée : l'autre poste doit l'avoir dans son code avant son prochain `npm run migrate`, sinon Sequelize voit une migration inconnue dans `SequelizeMeta`.
   - Ne jamais faire `migrate:undo` sur une migration créée par l'autre poste.
4. **Nouveau chat Claude** : lui demander de lire `RESUME-REPRISE.md` puis le plan du chantier visé, et préciser lequel des deux chantiers il prend.
5. **En fin de session** : mettre à jour ce fichier (section « État du code » et « Reste à faire ») dans le même commit que le travail, pour que l'autre poste le voie au prochain `git pull`.

## Conventions du projet (pour repartir vite)
- Backend : Express/Sequelize ESM, pattern composant `src/components/<feature>/<feature>.{controller,service,model}.js`, erreurs typées (`src/errors/Errors.js`), `requireRole()` middleware, constantes de statut (jamais de magic strings/numbers), migrations `.cjs` dans `backend/migrations/`.
- Fournisseurs externes derrière une abstraction avec mode dry-run (`src/notifications/providers/` ; même pattern prévu pour `src/routing/`).
- Frontend : Angular 21 standalone/signals, pages sous `frontend/src/app/pages/{admin,public,operator}/`, services API sous `core/services/`. Accès Google Maps centralisé dans `core/services/google-maps.service.ts`.
- Couleurs de marque (normes déc. 2026) : `--color-primary: #001a70` (bleu nuit), `--color-secondary: #888b8d` (gris acier, accents seulement), `--color-text: #2b2e33` pour le texte ; police Poppins (`--font-family`). Dans le backend : `src/documents/brand.js`.
- Vérifier réellement avant de dire que ça marche (script jetable ou test navigateur), lint backend propre, build Angular sans erreur, puis commit + push sur `main` avec un message en français qui explique le pourquoi. Aucun secret commité.
