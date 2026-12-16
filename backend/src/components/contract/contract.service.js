import db from "../../../models/index.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../errors/Errors.js";
import { CONTRACT_STATUS } from "./contract.constants.js";
import { logger } from "../../config/logger.js";
import { buildContractPdf } from "../../documents/contractPdf.js";
import { buildContractEmail } from "../../documents/contractEmail.js";
import { getContractEmailProvider, isContractEmailLive } from "../../notifications/providerFactory.js";
import { getContractTerms, getPaymentSchedule, getTaxNumbers } from "../setting/setting.service.js";
import {
  attachAmounts,
  computeInstallmentAmounts,
  createInstallments,
  installmentsFromSchedule,
  loadInstallments,
  normalizeContractInstallments,
  replaceInstallments,
  syncInvoiceWithInstallments
} from "./contractInstallment.service.js";
import * as invoiceService from "../invoice/invoice.service.js";
import { CONTRACT_INVOICE_ACTION, CONTRACT_INVOICE_ACTIONS, INVOICE_ISSUED_STATUSES, INVOICE_STATUS, INVOICE_TYPE } from "../invoice/invoice.constants.js";
import { computeTotals, normalizeLineItems } from "../invoice/invoice.money.js";

const { Contract, ContractItem, ContractInstallment, Client, ServiceAddress, Route, Invoice, InvoiceLine, RouteRunStop, sequelize, Sequelize } = db;
const { Op } = Sequelize;

const DEFAULT_ITEM_DESCRIPTION = "Déneigement saisonnier";
const MAX_ITEM_SUGGESTIONS = 50;

/** Rétrocompatibilité API : sans `Items` mais avec `Price`, une ligne unique « Déneigement saisonnier ». */
const normalizeItems = (items, fallbackPrice) => {
  if (items === undefined && fallbackPrice !== undefined && fallbackPrice !== null && fallbackPrice !== "") {
    items = [{ Description: DEFAULT_ITEM_DESCRIPTION, Quantity: 1, UnitPrice: fallbackPrice }];
  }
  return normalizeLineItems(items, "Le contrat doit contenir au moins une ligne.");
};

const itemsDiffer = (current, next) =>
  current.length !== next.length ||
  current.some((item, i) =>
    item.Description !== next[i].Description ||
    Number(item.Quantity) !== Number(next[i].Quantity) ||
    Number(item.UnitPrice) !== Number(next[i].UnitPrice)
  );

const replaceItems = async (contract, items, transaction) => {
  await ContractItem.destroy({ where: { ContractId: contract.Id }, transaction });
  await ContractItem.bulkCreate(items.map((item) => ({ ...item, ContractId: contract.Id })), { transaction });
  contract.Price = computeTotals(items).subtotal;
};

/**
 * Construit la référence FolloSOFT `YY-XXXX` : 2 derniers chiffres de l'année
 * de début de saison + numéro stable du client. Si le client a déjà un contrat
 * cette saison (multi-adresses), suffixe incrémental: `26-1001-2`, `26-1001-3`.
 * Basé sur le plus grand suffixe existant (pas le nombre de contrats) : après
 * la suppression d'un contrat, on ne réattribue jamais une référence déjà prise.
 */
const buildReference = async (seasonStartYear, clientNumber, transaction) => {
  const base = `${String(seasonStartYear).slice(-2)}-${clientNumber}`;
  const existing = await Contract.findAll({
    where: { Reference: { [Op.or]: [base, { [Op.like]: `${base}-%` }] } },
    attributes: ["Reference"],
    transaction
  });
  if (existing.length === 0) return base;
  const maxSuffix = existing.reduce((max, { Reference }) => {
    const suffix = Reference === base ? 1 : Number(Reference.slice(base.length + 1));
    return Number.isInteger(suffix) && suffix > max ? suffix : max;
  }, 1);
  return `${base}-${maxSuffix + 1}`;
};

const nextContractNumber = async (transaction) => {
  const max = await Contract.max("ContractNumber", { transaction });
  return (max || 0) + 1;
};

const defaultInclude = [
  { model: Client, as: "Client" },
  { model: ServiceAddress, as: "ServiceAddress" },
  { model: Route, as: "Route" }
];

const itemsInclude = { model: ContractItem, as: "Items", separate: true, order: [["SortOrder", "ASC"], ["Id", "ASC"]] };

export const getContracts = async ({ seasonYear, status, routeId, clientId } = {}) => {
  const where = {};
  if (seasonYear) where.SeasonStartYear = Number(seasonYear);
  if (status) where.Status = status;
  if (routeId) where.RouteId = routeId;
  if (clientId) where.ClientId = clientId;

  return Contract.findAll({
    where,
    // Paiements (non annulés) : la liste affiche le même montant figé que la fiche
    include: [
      ...defaultInclude,
      {
        model: Invoice,
        as: "Invoices",
        attributes: ["Id", "Status", "Amount", "InvoiceNumber", "IssuedAt", "PaidAt"],
        where: { Type: INVOICE_TYPE.CONTRACT, Status: { [Op.ne]: INVOICE_STATUS.CANCELLED } },
        required: false
      }
    ],
    order: [["Reference", "ASC"]]
  });
};

/** Total taxes incluses sur lequel se calculent les versements : le paiement en cours, sinon les éléments du contrat. */
const installmentBaseAmount = async (contract, transaction) => {
  const invoice = await invoiceService.getActiveInvoiceForContract(contract.Id, transaction);
  return invoice ? invoice.Amount : computeTotals([{ Description: "-", Quantity: 1, UnitPrice: contract.Price }]).total;
};

export const getContractById = async (id, transaction) => {
  const contract = await Contract.findByPk(id, { include: [...defaultInclude, itemsInclude], transaction });
  if (!contract) {
    throw new NotFoundError("Contrat introuvable.");
  }
  // Versements avec leur montant calculé (Amount) : payés = montant reçu, sinon part du reste à payer
  const installments = attachAmounts(await loadInstallments(contract.Id, transaction), await installmentBaseAmount(contract, transaction));
  contract.setDataValue("Installments", installments);
  return contract;
};

export const createContract = async (contractInfo) => {
  const { ClientId, ServiceAddressId, SeasonStartYear } = contractInfo;
  if (!ClientId || !ServiceAddressId || !SeasonStartYear) {
    throw new BadRequestError("ClientId, ServiceAddressId et SeasonStartYear sont requis.");
  }
  const items = normalizeItems(contractInfo.Items, contractInfo.Price);
  // Versements : ceux reçus, sinon le calendrier par défaut (Paramètres › Versements) pour la saison
  const installments = contractInfo.Installments !== undefined
    ? normalizeContractInstallments(contractInfo.Installments)
    : installmentsFromSchedule((await getPaymentSchedule()).values, SeasonStartYear, { notBefore: invoiceService.today() });

  return sequelize.transaction(async (transaction) => {
    const client = await Client.findByPk(ClientId, { transaction });
    if (!client) {
      throw new NotFoundError("Client introuvable.");
    }

    const address = await ServiceAddress.findByPk(ServiceAddressId, { transaction });
    if (!address || address.ClientId !== client.Id) {
      throw new BadRequestError("L'adresse de service n'appartient pas à ce client.");
    }

    const duplicate = await Contract.findOne({
      where: { ServiceAddressId, SeasonStartYear },
      transaction
    });
    if (duplicate) {
      throw new ConflictError(`Un contrat existe déjà pour cette adresse en saison ${SeasonStartYear} (${duplicate.Reference}).`);
    }

    const reference = await buildReference(SeasonStartYear, client.ClientNumber, transaction);
    const contractNumber = await nextContractNumber(transaction);

    // RouteSequence : seulement via PUT /route/:id/sequence ; un nouveau contrat arrive « à placer »
    const { Id, Items, Installments, RenewalNoticeSentAt, RouteSequence, ...fields } = contractInfo;
    const contract = await Contract.create(
      {
        ...fields,
        Reference: reference,
        ContractNumber: contractNumber,
        Price: computeTotals(items).subtotal
      },
      { transaction }
    );
    await ContractItem.bulkCreate(items.map((item) => ({ ...item, ContractId: contract.Id })), { transaction });
    await createInstallments(contract.Id, installments, transaction);

    // La facture (brouillon) naît avec le contrat : elle est prête à envoyer.
    if (contract.Status !== CONTRACT_STATUS.CANCELLED) {
      await invoiceService.createInvoiceFromContract(contract.Id, { transaction });
    }

    logger.info(`Nouveau contrat créé | ${contract.Reference} (#${contract.ContractNumber}) - client #${client.ClientNumber}`);
    return getContractById(contract.Id, transaction);
  });
};

/**
 * Modifie un contrat et, au besoin, sa facture en cours.
 *
 * `invoiceAction` (choix de l'utilisateur quand les lignes changent) :
 *  - "update"  : facture brouillon ou envoyée → réalignée sur les nouvelles
 *                lignes, même numéro (l'interface propose ensuite de renvoyer
 *                le contrat au client par courriel)
 *  - "replace" : facture envoyée   → annulée + nouvelle facture brouillon
 *                (gardé pour l'API ; l'interface ne le propose plus)
 *  - "none"    : facture laissée telle quelle (défaut)
 * Une facture payée n'est jamais touchée.
 *
 * Règles automatiques : contrat activé sans facture → facture générée ;
 * contrat annulé → facture non payée annulée (brouillon ou envoyée ; une facture payée reste).
 *
 * Retourne le contrat + `InvoiceSync` { action, invoiceNumber } pour informer l'interface.
 */
export const updateContract = async (id, contractInfo) => {
  const invoiceAction = contractInfo.invoiceAction ?? CONTRACT_INVOICE_ACTION.NONE;
  if (!CONTRACT_INVOICE_ACTIONS.includes(invoiceAction)) {
    throw new BadRequestError(`invoiceAction invalide : ${invoiceAction}.`);
  }

  return sequelize.transaction(async (transaction) => {
    const contract = await Contract.findByPk(id, { transaction });
    if (!contract) {
      throw new NotFoundError("Contrat introuvable.");
    }

    // Référence, numéro et rattachements structurants sont immuables ; Price est dérivé des lignes
    const { Id, Reference, ContractNumber, ClientId, SeasonStartYear, Price, Items, Installments, RouteSequence, invoiceAction: _action, ...updatable } = contractInfo;
    const previousStatus = contract.Status;
    const previousRouteId = contract.RouteId;
    Object.assign(contract, updatable);
    // Changement de route : la position n'a plus de sens, le contrat est « à placer » dans la nouvelle
    const routeKey = (value) => (value == null || value === "" ? null : Number(value));
    if (routeKey(contract.RouteId) !== routeKey(previousRouteId)) {
      contract.RouteSequence = null;
    }

    let itemsChanged = false;
    if (Items !== undefined) {
      const items = normalizeItems(Items);
      const current = await ContractItem.findAll({ where: { ContractId: contract.Id }, order: [["SortOrder", "ASC"], ["Id", "ASC"]], transaction });
      itemsChanged = itemsDiffer(current, items);
      if (itemsChanged) await replaceItems(contract, items, transaction);
    }
    await contract.save({ transaction });
    if (Installments !== undefined) {
      await replaceInstallments(contract.Id, Installments, transaction);
    }

    let invoice = await invoiceService.getActiveInvoiceForContract(contract.Id, transaction);
    let action = "unchanged";

    if (contract.Status === CONTRACT_STATUS.CANCELLED && previousStatus !== CONTRACT_STATUS.CANCELLED) {
      if (invoice && invoice.Status !== INVOICE_STATUS.PAID) {
        await invoiceService.cancelInvoice(invoice.Id, { transaction });
        action = "cancelled";
      }
    } else if (!invoice && contract.Status === CONTRACT_STATUS.ACTIVE) {
      invoice = await invoiceService.createInvoiceFromContract(contract.Id, { transaction });
      action = "created";
    } else if (invoice && itemsChanged && invoice.Status !== INVOICE_STATUS.PAID) {
      if (invoiceAction === CONTRACT_INVOICE_ACTION.UPDATE) {
        await invoiceService.refreshFromContract(invoice, transaction);
        action = "updated";
      } else if (invoiceAction === CONTRACT_INVOICE_ACTION.REPLACE) {
        if (!INVOICE_ISSUED_STATUSES.includes(invoice.Status)) {
          throw new ConflictError(`La facture ${invoice.InvoiceNumber} ne peut pas être remplacée (statut : ${invoice.Status}).`);
        }
        invoice = await invoiceService.replaceInvoice(invoice.Id, { transaction });
        action = "replaced";
      }
    }

    // Échéance (et statut) du paiement selon le calendrier, qui a pu changer
    if (Installments !== undefined && invoice) {
      await syncInvoiceWithInstallments(invoice, { today: invoiceService.today(), transaction });
    }

    const result = (await getContractById(contract.Id, transaction)).toJSON();
    result.InvoiceSync = { action, invoiceNumber: invoice?.InvoiceNumber ?? null };
    return result;
  });
};

/**
 * Versement reçu : montant figé (sa part de ce qui reste à payer). Un contrat
 * pas encore envoyé est considéré émis. Le dernier versement reçu rend le
 * paiement « payé » ; sinon l'échéance passe au versement suivant.
 */
export const payInstallment = async (contractId, installmentId) => {
  return sequelize.transaction(async (transaction) => {
    const { installment, invoice } = await loadInstallmentForPayment(contractId, installmentId, transaction);
    if (installment.PaidAt) {
      throw new ConflictError(`Le versement du ${installment.DueDate} est déjà payé.`);
    }
    if (invoice.Status === INVOICE_STATUS.PAID) {
      throw new ConflictError("Ce contrat est déjà payé.");
    }
    const installments = await loadInstallments(contractId, transaction);
    const amounts = computeInstallmentAmounts(installments, invoice.Amount);
    const index = installments.findIndex((row) => row.Id === installment.Id);

    installment.PaidAt = invoiceService.today();
    installment.PaidAmount = amounts[index];
    await installment.save({ transaction });

    await invoiceService.markIssued(invoice, { transaction });
    await syncInvoiceWithInstallments(invoice, { today: invoiceService.today(), transaction });
    logger.info(`Versement reçu | contrat #${contractId} - ${installment.DueDate} - ${installment.PaidAmount}$ (${invoice.InvoiceNumber} : ${invoice.Status})`);
    return getContractById(contractId, transaction);
  });
};

/** Annule un versement marqué payé par erreur : le paiement redevient dû (envoyé ou en retard). */
export const unpayInstallment = async (contractId, installmentId) => {
  return sequelize.transaction(async (transaction) => {
    const { installment, invoice } = await loadInstallmentForPayment(contractId, installmentId, transaction);
    if (!installment.PaidAt) {
      throw new ConflictError(`Le versement du ${installment.DueDate} n'est pas payé.`);
    }
    installment.PaidAt = null;
    installment.PaidAmount = null;
    await installment.save({ transaction });

    if (invoice.Status === INVOICE_STATUS.PAID) invoice.Status = INVOICE_STATUS.SENT;
    await syncInvoiceWithInstallments(invoice, { today: invoiceService.today(), transaction });
    logger.info(`Versement remis à payer | contrat #${contractId} - ${installment.DueDate} (${invoice.InvoiceNumber} : ${invoice.Status})`);
    return getContractById(contractId, transaction);
  });
};

const loadInstallmentForPayment = async (contractId, installmentId, transaction) => {
  const installment = await ContractInstallment.findOne({ where: { Id: installmentId, ContractId: contractId }, transaction });
  if (!installment) {
    throw new NotFoundError("Versement introuvable.");
  }
  const invoice = await invoiceService.getActiveInvoiceForContract(contractId, transaction);
  if (!invoice) {
    throw new BadRequestError("Aucun montant à payer n'est établi pour ce contrat.");
  }
  return { installment, invoice };
};

/** Descriptions déjà utilisées, les plus fréquentes d'abord (autocomplétion des lignes). */
export const getItemSuggestions = async () => {
  const rows = await ContractItem.findAll({
    attributes: ["Description", [sequelize.fn("COUNT", sequelize.col("Id")), "uses"]],
    group: ["Description"],
    order: [[sequelize.literal("uses"), "DESC"], ["Description", "ASC"]],
    limit: MAX_ITEM_SUGGESTIONS,
    raw: true
  });
  return rows.map((row) => row.Description);
};

/**
 * Annule un contrat : il sort des routes, des tournées et des notifications,
 * mais reste dans l'historique (passages, paiements).
 *
 * Paiement en cours :
 *  - brouillon ou envoyé non payé → annulé (il garde son numéro dans
 *    l'historique) ;
 *  - payé → laissé tel quel (remboursement éventuel à régler à la main).
 *
 * Retourne le contrat + `InvoiceSync` { action, invoiceNumber }.
 */
export const cancelContract = async (id) => {
  return sequelize.transaction(async (transaction) => {
    const contract = await Contract.findByPk(id, { transaction });
    if (!contract) {
      throw new NotFoundError("Contrat introuvable.");
    }
    if (contract.Status === CONTRACT_STATUS.CANCELLED) {
      throw new ConflictError(`Le contrat ${contract.Reference} est déjà annulé.`);
    }
    contract.Status = CONTRACT_STATUS.CANCELLED;
    await contract.save({ transaction });

    const invoice = await invoiceService.getActiveInvoiceForContract(contract.Id, transaction);
    let action = "unchanged";
    if (invoice && invoice.Status !== INVOICE_STATUS.PAID) {
      await invoiceService.cancelInvoice(invoice.Id, { transaction });
      action = "cancelled";
    } else if (invoice) {
      action = "paid";
    }
    logger.info(`Contrat annulé | ${contract.Reference}${action === "cancelled" ? ` - facture ${invoice.InvoiceNumber} annulée` : ""}`);

    const result = (await getContractById(contract.Id, transaction)).toJSON();
    result.InvoiceSync = { action, invoiceNumber: invoice?.InvoiceNumber ?? null };
    return result;
  });
};

/**
 * Supprime définitivement un contrat créé par erreur. Refusé dès qu'il a une
 * trace à conserver : un paiement envoyé au client ou payé (même annulé
 * depuis : il a existé pour le client et la comptabilité) ou un passage
 * de tournée. Dans ces cas, on annule le contrat.
 * Les brouillons de paiement jamais envoyés sont supprimés avec lui.
 */
export const deleteContract = async (id) => {
  return sequelize.transaction(async (transaction) => {
    const contract = await Contract.findByPk(id, { transaction });
    if (!contract) {
      throw new NotFoundError("Contrat introuvable.");
    }

    const invoices = await Invoice.findAll({ where: { ContractId: contract.Id }, transaction });
    const issued = invoices.find((invoice) => invoice.IssuedAt || ![INVOICE_STATUS.DRAFT, INVOICE_STATUS.CANCELLED].includes(invoice.Status));
    if (issued) {
      throw new ConflictError(`Le contrat ${contract.Reference} a été envoyé au client (N° ${issued.InvoiceNumber}) : il ne peut pas être supprimé. Annulez-le plutôt.`);
    }
    const stops = await RouteRunStop.count({ where: { ContractId: contract.Id }, transaction });
    if (stops > 0) {
      throw new ConflictError(`Le contrat ${contract.Reference} a déjà des passages de tournée : il ne peut pas être supprimé. Annulez-le plutôt.`);
    }

    const invoiceIds = invoices.map((invoice) => invoice.Id);
    if (invoiceIds.length > 0) {
      // Un brouillon remplaçant pointe vers l'ancien : on détache avant de supprimer
      await Invoice.update({ ReplacesInvoiceId: null }, { where: { ReplacesInvoiceId: invoiceIds }, transaction });
      await InvoiceLine.destroy({ where: { InvoiceId: invoiceIds }, transaction });
      await Invoice.destroy({ where: { Id: invoiceIds }, transaction });
    }
    await ContractItem.destroy({ where: { ContractId: contract.Id }, transaction });
    await ContractInstallment.destroy({ where: { ContractId: contract.Id }, transaction });
    await contract.destroy({ transaction });

    logger.info(`Contrat supprimé | ${contract.Reference} (#${contract.ContractNumber})${invoiceIds.length ? ` - ${invoiceIds.length} brouillon(s) de paiement supprimé(s)` : ""}`);
    return { deleted: true, reference: contract.Reference };
  });
};

/**
 * Roulement de saison: chaque contrat actif de la saison source engendre un
 * contrat `draft` pour la saison suivante (même adresse, même route, prix
 * reporté), avec sa nouvelle référence et son nouveau numéro.
 */
export const rolloverSeason = async ({ fromSeasonYear }) => {
  if (!fromSeasonYear) {
    throw new BadRequestError("fromSeasonYear est requis.");
  }
  const sourceYear = Number(fromSeasonYear);
  const targetYear = sourceYear + 1;

  // Nouvelle saison : calendrier par défaut actuel (une entente particulière se refait sur la fiche)
  const installments = installmentsFromSchedule((await getPaymentSchedule()).values, targetYear, { notBefore: invoiceService.today() });

  return sequelize.transaction(async (transaction) => {
    const activeContracts = await Contract.findAll({
      where: { SeasonStartYear: sourceYear, Status: CONTRACT_STATUS.ACTIVE },
      include: [{ model: Client, as: "Client" }, itemsInclude],
      order: [["Reference", "ASC"]],
      transaction
    });

    const created = [];
    const skipped = [];

    for (const source of activeContracts) {
      const existing = await Contract.findOne({
        where: { ServiceAddressId: source.ServiceAddressId, SeasonStartYear: targetYear },
        transaction
      });
      if (existing) {
        skipped.push({ reference: source.Reference, reason: `déjà roulé (${existing.Reference})` });
        continue;
      }

      const reference = await buildReference(targetYear, source.Client.ClientNumber, transaction);
      const contractNumber = await nextContractNumber(transaction);

      const newContract = await Contract.create(
        {
          Reference: reference,
          ContractNumber: contractNumber,
          ClientId: source.ClientId,
          ServiceAddressId: source.ServiceAddressId,
          RouteId: source.RouteId,
          RouteSequence: source.RouteSequence,
          SeasonStartYear: targetYear,
          StartDate: shiftDateOneYear(source.StartDate),
          EndDate: shiftDateOneYear(source.EndDate),
          Price: source.Price,
          Status: CONTRACT_STATUS.DRAFT,
          RenewedFromContractId: source.Id
        },
        { transaction }
      );
      // Lignes reportées telles quelles ; la facture viendra à l'activation du contrat.
      await ContractItem.bulkCreate(
        source.Items.map(({ Description, Quantity, UnitPrice, SortOrder }) => ({ ContractId: newContract.Id, Description, Quantity, UnitPrice, SortOrder })),
        { transaction }
      );
      await createInstallments(newContract.Id, installments, transaction);
      created.push(newContract);
    }

    logger.info(`Roulement de saison ${sourceYear} → ${targetYear} | ${created.length} créés, ${skipped.length} ignorés`);
    return { targetYear, createdCount: created.length, skipped, created };
  });
};

const shiftDateOneYear = (dateOnly) => {
  const [year, month, rawDay] = String(dateOnly).split("-").map(Number);
  // 29 février → 28 février l'année suivante
  const day = month === 2 && rawDay === 29 ? 28 : rawDay;
  return `${year + 1}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
};

/* ------------------------------------------------------------------ */
/* Document PDF du contrat (le contrat fait office de facture)         */
/* ------------------------------------------------------------------ */

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const loadForDocument = async (id) => {
  const contract = await Contract.findByPk(id, {
    include: [
      { model: Client, as: "Client" },
      { model: ServiceAddress, as: "ServiceAddress" }
    ]
  });
  if (!contract) {
    throw new NotFoundError("Contrat introuvable.");
  }
  const active = await invoiceService.getActiveInvoiceForContract(contract.Id);
  if (!active) {
    throw new BadRequestError("Aucun montant à payer n'est établi pour ce contrat.");
  }
  const invoice = await Invoice.findByPk(active.Id, {
    include: [{ model: InvoiceLine, as: "Lines", separate: true, order: [["SortOrder", "ASC"]] }]
  });
  const installments = attachAmounts(await loadInstallments(contract.Id), invoice.Amount);
  return { contract, invoice, installments };
};

/**
 * Tant que le paiement est un brouillon, l'aperçu montre l'échéance qui sera
 * appliquée à l'envoi ; une fois envoyé, il montre les dates figées.
 */
const documentDates = (invoice, requestedDueDate, installments = []) => {
  if (requestedDueDate && !DATE_ONLY.test(requestedDueDate)) {
    throw new BadRequestError("dueDate doit être au format AAAA-MM-JJ.");
  }
  const isDraft = invoice.Status === INVOICE_STATUS.DRAFT;
  // Versements : l'échéance est celle du prochain versement, la date demandée ne s'applique pas
  const nextInstallment = installments.find((row) => !row.PaidAt);
  return {
    issueDate: invoice.IssuedAt || invoiceService.today(),
    dueDate: nextInstallment?.DueDate ?? (isDraft ? invoiceService.resolveDueDate(invoice, requestedDueDate) : invoice.DueDate)
  };
};

/** Conditions figées si le contrat a été envoyé, sinon les valeurs actuelles des paramètres. */
const termsFor = async (invoice) => invoice.TermsSnapshot ?? (await getContractTerms()).values;

const documentFilename = (contract, invoice) => `Contrat-${contract.Reference}-${invoice.InvoiceNumber}.pdf`;

export const getContractDocument = async (id, { dueDate } = {}) => {
  const { contract, invoice, installments } = await loadForDocument(id);
  const buffer = await buildContractPdf({ contract, invoice, installments, ...documentDates(invoice, dueDate, installments), terms: await termsFor(invoice), taxNumbers: (await getTaxNumbers()).values });
  return { buffer, filename: documentFilename(contract, invoice) };
};

/**
 * Envoie le contrat PDF au client par courriel, puis marque le paiement
 * « envoyé » (échéance figée). Un contrat déjà envoyé peut être renvoyé
 * sans changer ses dates. Indépendant de NOTIFICATIONS_DRY_RUN (réservé aux
 * notifications aux résidents) : envoi réel dès que SMTP est configuré. Sans
 * SMTP, ou avec CONTRACT_EMAIL_DRY_RUN=true, le courriel est seulement
 * journalisé (`dryRun: true` dans la réponse).
 */
export const sendContractToClient = async (id, { dueDate } = {}) => {
  const { contract, invoice, installments } = await loadForDocument(id);
  const to = contract.Client?.Email?.trim();
  if (!to) {
    throw new BadRequestError("Ce client n'a pas d'adresse courriel. Ajoutez-la sur sa fiche, ou téléchargez le contrat et marquez-le envoyé.");
  }
  if (invoice.Status === INVOICE_STATUS.PAID) {
    throw new ConflictError("Ce contrat est déjà payé.");
  }

  const dates = documentDates(invoice, dueDate, installments);
  const pdf = await buildContractPdf({ contract, invoice, installments, ...dates, terms: await termsFor(invoice), taxNumbers: (await getTaxNumbers()).values });
  const email = buildContractEmail({ contract, invoice, installments, dueDate: dates.dueDate });

  // Courriel d'abord : si l'envoi échoue, le contrat reste « à envoyer ».
  await getContractEmailProvider().send({
    to,
    ...email,
    attachments: [{ filename: documentFilename(contract, invoice), content: pdf, contentType: "application/pdf" }]
  });

  if (invoice.Status === INVOICE_STATUS.DRAFT) {
    await invoiceService.sendInvoice(invoice.Id, { dueDate: dates.dueDate, sentToEmail: to });
  } else {
    invoice.SentToEmail = to;
    await invoice.save();
  }
  logger.info(`Contrat envoyé par courriel | ${contract.Reference} → ${to}`);

  return {
    sentTo: to,
    dryRun: !isContractEmailLive(),
    invoice: await invoiceService.getInvoiceById(invoice.Id)
  };
};
