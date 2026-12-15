/* eslint-disable no-console -- script CLI */
/**
 * Génère et marque « envoyées » les factures de tous les contrats actifs, sans
 * envoyer de courriel (les contrats ont été remis aux clients hors de l'app).
 *
 *   node scripts/send-contract-invoices.js                         # aperçu, n'écrit rien
 *   node scripts/send-contract-invoices.js --confirm               # applique
 *   node scripts/send-contract-invoices.js --season=2026           # une saison seulement
 *   node scripts/send-contract-invoices.js --due=2027-01-15        # échéance (défaut : 30 jours)
 *
 * Pour chaque contrat actif :
 *   - facture brouillon (créée avec le contrat ou par l'import) → réalignée sur les
 *     lignes du contrat puis marquée envoyée (date d'émission = aujourd'hui, conditions figées) ;
 *   - aucune facture en cours → créée à partir des lignes du contrat, puis marquée envoyée ;
 *   - déjà envoyée, en retard ou payée → laissée telle quelle (jamais de doublon).
 * Passe par les mêmes services que le bouton « Marquer envoyé » de l'interface.
 * Relançable : un deuxième passage ne trouve plus rien à faire.
 */
import db from "../models/index.js";
import * as invoiceService from "../src/components/invoice/invoice.service.js";
import { CONTRACT_STATUS } from "../src/components/contract/contract.constants.js";
import { INVOICE_STATUS } from "../src/components/invoice/invoice.constants.js";

const { Contract, Client, sequelize } = db;

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const ACTION = {
  SEND_DRAFT: "brouillon → envoyée",
  CREATE_AND_SEND: "créée → envoyée",
  NO_ITEMS: "aucune ligne, ignoré",
  ALREADY: "déjà émise"
};

const clientLabel = (client) =>
  client?.CompanyName || [client?.FirstName, client?.LastName].filter(Boolean).join(" ") || `#${client?.ClientNumber}`;

const argValue = (args, name) => args.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];

const main = async () => {
  const args = process.argv.slice(2);
  const confirm = args.includes("--confirm");
  const season = argValue(args, "season");
  const dueDate = argValue(args, "due");
  if (season && !/^\d{4}$/.test(season)) throw new Error("--season doit être une année (ex. --season=2026).");
  if (dueDate && !DATE_ONLY.test(dueDate)) throw new Error("--due doit être au format AAAA-MM-JJ.");

  console.log(`Base : ${sequelize.config.database} @ ${sequelize.config.host}`);
  console.log(confirm ? "APPLICATION" : "APERÇU (rien n'est écrit ; ajouter --confirm pour appliquer)");
  console.log("Aucun courriel n'est envoyé aux clients.\n");

  const where = { Status: CONTRACT_STATUS.ACTIVE };
  if (season) where.SeasonStartYear = Number(season);
  const contracts = await Contract.findAll({
    where,
    include: [{ model: Client, as: "Client" }],
    order: [["Reference", "ASC"]]
  });

  const counts = Object.fromEntries(Object.values(ACTION).map((a) => [a, 0]));
  let total = 0;
  const failures = [];

  for (const contract of contracts) {
    const active = await invoiceService.getActiveInvoiceForContract(contract.Id);
    const itemCount = await db.ContractItem.count({ where: { ContractId: contract.Id } });
    let action;
    if (active && active.Status !== INVOICE_STATUS.DRAFT) action = ACTION.ALREADY;
    else if (itemCount === 0) action = ACTION.NO_ITEMS;
    else action = active ? ACTION.SEND_DRAFT : ACTION.CREATE_AND_SEND;

    let invoice = active;
    if (confirm && (action === ACTION.SEND_DRAFT || action === ACTION.CREATE_AND_SEND)) {
      try {
        invoice = await sequelize.transaction(async (transaction) =>
          active
            ? invoiceService.refreshDraftFromContract(active, transaction)
            : invoiceService.createInvoiceFromContract(contract.Id, { transaction })
        );
        invoice = await invoiceService.sendInvoice(invoice.Id, { dueDate });
      } catch (error) {
        failures.push(`${contract.Reference} : ${error.message}`);
        console.log(`  ! ${contract.Reference.padEnd(9)} ${clientLabel(contract.Client).padEnd(30)} ÉCHEC : ${error.message}`);
        continue;
      }
    }

    counts[action]++;
    if (action !== ACTION.ALREADY && action !== ACTION.NO_ITEMS) total += Number(invoice?.Amount ?? 0);
    const number = invoice?.InvoiceNumber ?? "(nouvelle)";
    const status = action === ACTION.ALREADY ? ` (${active.Status})` : "";
    console.log(`  ${action === ACTION.ALREADY ? "=" : action === ACTION.NO_ITEMS ? "-" : "+"} ${contract.Reference.padEnd(9)} ${clientLabel(contract.Client).padEnd(30)} ${number.padEnd(14)} ${action}${status}`);
  }

  console.log(`\n${contracts.length} contrat(s) actif(s)${season ? ` pour la saison ${season}-${Number(season) + 1}` : ""}.`);
  for (const [action, count] of Object.entries(counts)) console.log(`  ${action.padEnd(22)} ${count}`);
  console.log(confirm
    ? `Montant marqué envoyé : ${total.toFixed(2)} $ (taxes incluses).`
    : `Montant des brouillons à marquer envoyés : ${total.toFixed(2)} $ (taxes incluses, hors factures à créer).`);
  if (failures.length) {
    console.log(`\n${failures.length} échec(s) :`);
    for (const failure of failures) console.log(`  ${failure}`);
    process.exitCode = 1;
  }
};

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => sequelize.close());
