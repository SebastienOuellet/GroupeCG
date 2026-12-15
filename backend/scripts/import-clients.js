/* eslint-disable no-console -- script CLI */
/**
 * Import des clients de la saison à partir d'un fichier JSON (préparé depuis la liste
 * Excel des soumissions acceptées) : un client, ses adresses de service et, pour chaque
 * adresse qui a une soumission de déneigement, un contrat ACTIF avec ses lignes.
 * Le contrat est ce qui rend le client joignable par les notifications (route, tournée,
 * portail) : sans contrat actif, une adresse ne reçoit rien.
 *
 *   node scripts/import-clients.js <fichier.json>              # aperçu, n'écrit rien
 *   node scripts/import-clients.js <fichier.json> --confirm    # importe
 *   node scripts/import-clients.js --remove --confirm          # retire tout ce qui a été importé
 *   node scripts/import-clients.js --format-phones --confirm   # +18195551234 → 8195551234 (clients importés)
 *
 * Passe par les mêmes services que l'interface (numéro client, référence, facture brouillon).
 * Aucun courriel ni SMS n'est envoyé. Relançable : un client dont le courriel ou le
 * téléphone existe déjà est ignoré. Le fichier JSON contient des renseignements
 * personnels : il ne doit pas être versionné (scripts/data/ est ignoré par git).
 */
import fs from "node:fs";
import db from "../models/index.js";
import * as clientService from "../src/components/client/client.service.js";
import * as contractService from "../src/components/contract/contract.service.js";
import * as consentService from "../src/components/consent/consent.service.js";
import { CONTRACT_STATUS } from "../src/components/contract/contract.constants.js";
import { CONSENT_METHODS, PERSON_TYPES } from "../src/components/consent/consent.constants.js";

const { Client, ServiceAddress, sequelize, Sequelize } = db;
const { Op } = Sequelize;

/** Marque les clients importés (visible dans les notes de la fiche) : sert à --remove. */
const IMPORT_MARKER = "Importé de la liste des soumissions";

const displayName = (c) => c.CompanyName || `${c.FirstName} ${c.LastName}`;

const findExisting = async (c) => {
  const or = [];
  if (c.Email) or.push({ Email: { [Op.iLike]: c.Email } });
  if (c.Phone) {
    const digits = c.Phone.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
    or.push(sequelize.where(sequelize.fn("regexp_replace", sequelize.col("Phone"), "\\D", "", "g"), { [Op.in]: [digits, `1${digits}`] }));
  }
  return or.length ? Client.findOne({ where: { [Op.or]: or } }) : null;
};

const importClient = async (c, data) => {
  const client = await clientService.createClient({
    FirstName: c.FirstName,
    LastName: c.LastName,
    CompanyName: c.CompanyName,
    Email: c.Email,
    Phone: formatPhone(c.Phone) || null,
    SmsConsent: true,
    EmailConsent: true,
    VoiceConsent: false,
    Notes: `${IMPORT_MARKER} (saison ${data.season}-${data.season + 1}).`
  });
  await consentService.logPersonConsentChanges(PERSON_TYPES.CLIENT, client, null, { method: CONSENT_METHODS.ADMIN });

  const contracts = [];
  for (const a of c.addresses) {
    const { quote, Items, ...addressFields } = a;
    const address = await ServiceAddress.create({ ...addressFields, ClientId: client.Id });
    if (!Items?.length) continue;
    const contract = await contractService.createContract({
      ClientId: client.Id,
      ServiceAddressId: address.Id,
      SeasonStartYear: data.season,
      StartDate: data.startDate,
      EndDate: data.endDate,
      Status: CONTRACT_STATUS.ACTIVE,
      Items,
      Notes: quote ? `Soumission no ${quote}` : null
    });
    contracts.push(contract);
  }
  return { client, contracts };
};

const removeImported = async (confirm) => {
  const clients = await Client.findAll({ where: { Notes: { [Op.like]: `${IMPORT_MARKER}%` } }, attributes: ["Id"] });
  const clientIds = clients.map((c) => c.Id);
  console.log(`${clientIds.length} client(s) importé(s) trouvé(s).`);
  if (!clientIds.length || !confirm) return;
  await sequelize.transaction(async (transaction) => {
    const q = (sql) => sequelize.query(sql, { replacements: { clientIds }, transaction });
    const contractIds = `SELECT "Id" FROM "Contracts" WHERE "ClientId" IN (:clientIds)`;
    await q(`DELETE FROM "NotificationDeliveries" WHERE "ContractId" IN (${contractIds})`);
    await q(`DELETE FROM "RouteRunStops" WHERE "ContractId" IN (${contractIds})`);
    await q(`DELETE FROM "InvoiceLines" WHERE "InvoiceId" IN (SELECT "Id" FROM "Invoices" WHERE "ClientId" IN (:clientIds) OR "ContractId" IN (${contractIds}))`);
    await q(`DELETE FROM "Invoices" WHERE "ClientId" IN (:clientIds) OR "ContractId" IN (${contractIds})`);
    await q(`DELETE FROM "ContractItems" WHERE "ContractId" IN (${contractIds})`);
    await q(`UPDATE "Contracts" SET "RenewedFromContractId" = NULL WHERE "RenewedFromContractId" IN (${contractIds})`);
    await q(`DELETE FROM "Contracts" WHERE "ClientId" IN (:clientIds)`);
    await q(`DELETE FROM "Tenants" WHERE "ServiceAddressId" IN (SELECT "Id" FROM "ServiceAddresses" WHERE "ClientId" IN (:clientIds))`);
    await q(`DELETE FROM "ServiceAddresses" WHERE "ClientId" IN (:clientIds)`);
    await q(`DELETE FROM "ConsentLogs" WHERE "PersonType" = '${PERSON_TYPES.CLIENT}' AND "PersonId" IN (:clientIds)`);
    await q(`DELETE FROM "Clients" WHERE "Id" IN (:clientIds)`);
  });
  console.log("Supprimés.");
};

/** 10 chiffres collés, comme l'application les enregistre ; l'envoi SMS remet le numéro en +1XXXXXXXXXX. */
const formatPhone = (phone) => {
  const digits = String(phone || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return digits.length === 10 ? digits : phone;
};

const formatImportedPhones = async (confirm) => {
  const imported = await Client.findAll({ where: { Notes: { [Op.like]: `${IMPORT_MARKER}%` }, Phone: { [Op.ne]: null } } });
  const clients = imported.filter((client) => formatPhone(client.Phone) !== client.Phone);
  console.log(`${imported.length} client(s) importé(s) avec un téléphone.`);
  for (const client of clients) {
    console.log(`  ${client.Phone} → ${formatPhone(client.Phone)}  (#${client.ClientNumber})`);
    if (confirm) await client.update({ Phone: formatPhone(client.Phone) });
  }
  console.log(`${clients.length} numéro(s) ${confirm ? "reformaté(s)" : "à reformater (ajouter --confirm)"}.`);
};

const main = async () => {
  const args = process.argv.slice(2);
  const confirm = args.includes("--confirm");
  console.log(`Base : ${sequelize.config.database} @ ${sequelize.config.host}`);
  if (args.includes("--remove")) return removeImported(confirm);
  if (args.includes("--format-phones")) return formatImportedPhones(confirm);

  const file = args.find((a) => !a.startsWith("--"));
  if (!file) throw new Error("Usage : node scripts/import-clients.js <fichier.json> [--confirm]");
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  console.log(confirm ? "IMPORT" : "APERÇU (rien n'est écrit ; ajouter --confirm pour importer)");

  let created = 0, contractsCreated = 0, skipped = 0, total = 0;
  for (const c of data.clients) {
    const existing = await findExisting(c);
    if (existing) {
      skipped++;
      console.log(`  = ${displayName(c).padEnd(28)} déjà présent (client #${existing.ClientNumber}), ignoré`);
      continue;
    }
    const amount = c.addresses.flatMap((a) => a.Items || []).reduce((s, i) => s + i.Quantity * i.UnitPrice, 0);
    total += amount;
    const label = c.addresses.map((a) => `${a.CivicNumber} ${a.Street}`).join(" + ") || "(sans adresse)";
    if (confirm) {
      const { client, contracts } = await importClient(c, data);
      created++;
      contractsCreated += contracts.length;
      console.log(`  + #${client.ClientNumber} ${displayName(c).padEnd(28)} ${label.padEnd(34)} ${contracts.map((k) => k.Reference).join(", ") || "aucun contrat"}`);
    } else {
      created++;
      contractsCreated += c.addresses.filter((a) => a.Items?.length).length;
      console.log(`  + ${displayName(c).padEnd(28)} ${label.padEnd(34)} ${amount.toFixed(2)} $`);
    }
    for (const w of c.warnings || []) console.log(`      ! ${w}`);
  }
  for (const s of data.skippedQuotes || []) console.log(`  x Soumission ${s.quote} (${s.client}) non importée : ${s.reason}`);
  console.log(`\n${created} client(s), ${contractsCreated} contrat(s) actif(s), ${total.toFixed(2)} $ avant taxes ; ${skipped} déjà présent(s).`);
};

main()
  .catch((error) => {
    console.error(`ÉCHEC : ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => sequelize.close());
