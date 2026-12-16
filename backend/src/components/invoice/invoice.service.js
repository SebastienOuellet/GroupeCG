import db from "../../../models/index.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../errors/Errors.js";
import { logger } from "../../config/logger.js";
import { DEFAULT_PAYMENT_TERMS_DAYS, INVOICE_EDITABLE_STATUSES, INVOICE_STATUS, INVOICE_TYPE } from "./invoice.constants.js";
import { computeTotals, normalizeLineItems } from "./invoice.money.js";
import { getContractTerms } from "../setting/setting.service.js";

import { markAllInstallmentsPaid, syncInvoiceWithInstallments } from "../contract/contractInstallment.service.js";
import { diffSnapshots, recordHistory } from "../history/history.service.js";
import { HISTORY_ACTION } from "../history/history.constants.js";

const { Invoice, InvoiceLine, Contract, ContractItem, Client, sequelize, Sequelize } = db;
const { Op } = Sequelize;

/** Dates comptables à l'heure du Québec (toISOString() = UTC : le soir, on basculait au lendemain). */
const BUSINESS_TIMEZONE = "America/Toronto";
const toBusinessDate = (date) => date.toLocaleDateString("en-CA", { timeZone: BUSINESS_TIMEZONE });
export const today = () => toBusinessDate(new Date());
const addDays = (days) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return toBusinessDate(date);
};

/**
 * Numérotation FAC-YYYY-NNNN, séquence par année civile (année de création
 * de la facture, pas de la saison du contrat). Les factures annulées gardent
 * leur numéro : la séquence reste continue, sans trou, pour la comptabilité.
 */
const buildInvoiceNumber = async (year, transaction) => {
  const prefix = `FAC-${year}-`;
  const existing = await Invoice.findAll({
    where: { InvoiceNumber: { [Op.like]: `${prefix}%` } },
    attributes: ["InvoiceNumber"],
    transaction
  });

  const maxSeq = existing.reduce((max, invoice) => {
    const seq = parseInt(invoice.InvoiceNumber.slice(prefix.length), 10);
    return Number.isFinite(seq) && seq > max ? seq : max;
  }, 0);

  return `${prefix}${String(maxSeq + 1).padStart(4, "0")}`;
};

/* Historique : seules les actions demandées par l'utilisateur (`audit: { actor }`) sont tracées ;
   les appels internes (depuis le contrat) sont tracés par le service des contrats. */
const formatMoney = (value) => `${Number(value ?? 0).toFixed(2).replace(".", ",")} $`;
const invoiceLabel = (invoice) => (invoice.Type === INVOICE_TYPE.CONTRACT ? "Montant à payer" : "Facture");

const INVOICE_HISTORY_LABELS = {
  DueDate: "Échéance",
  Lines: "Lignes",
  Amount: "Montant",
  Notes: "Notes internes"
};

const invoiceSnapshot = async (invoice, transaction) => {
  const lines = await InvoiceLine.findAll({ where: { InvoiceId: invoice.Id }, order: [["SortOrder", "ASC"]], transaction });
  return {
    DueDate: invoice.DueDate,
    Lines: lines.map((line) => `${line.Description} (${Number(line.Quantity)} × ${formatMoney(line.UnitPrice)})`).join(" ; "),
    Amount: formatMoney(invoice.Amount),
    Notes: invoice.Notes
  };
};

const track = (audit, invoice, { action, summary, changes = null, reason = null }, transaction) =>
  audit
    ? recordHistory({ contractId: invoice.ContractId, invoiceId: invoice.Id, action, summary, changes, reason, actor: audit.actor ?? null }, transaction)
    : null;

const linesInclude = { model: InvoiceLine, as: "Lines", separate: true, order: [["SortOrder", "ASC"]] };

const defaultInclude = [
  { model: Client, as: "Client" },
  { model: Contract, as: "Contract", include: [{ model: Client, as: "Client" }] },
  linesInclude,
  { model: Invoice, as: "ReplacesInvoice", attributes: ["Id", "InvoiceNumber"] }
];

export const getInvoices = async ({ contractId, clientId, type, status, year } = {}) => {
  const where = {};
  if (contractId) where.ContractId = contractId;
  if (clientId) where.ClientId = clientId;
  if (type) where.Type = type;
  if (status) where.Status = status;
  // Année comptable = date d'émission (envoi). Les brouillons n'ont pas d'année.
  if (year) where.IssuedAt = { [Op.between]: [`${Number(year)}-01-01`, `${Number(year)}-12-31`] };

  return Invoice.findAll({ where, include: defaultInclude, order: [["InvoiceNumber", "DESC"]] });
};

export const getInvoiceById = async (id, transaction) => {
  const invoice = await Invoice.findByPk(id, { include: defaultInclude, transaction });
  if (!invoice) {
    throw new NotFoundError("Facture introuvable.");
  }
  return invoice;
};

/** Facture « en cours » d'un contrat : la plus récente non annulée (au plus une). */
export const getActiveInvoiceForContract = async (contractId, transaction) =>
  Invoice.findOne({
    where: { ContractId: contractId, Type: INVOICE_TYPE.CONTRACT, Status: { [Op.ne]: INVOICE_STATUS.CANCELLED } },
    order: [["Id", "DESC"]],
    transaction
  });

const loadContractItems = async (contractId, transaction) => {
  const items = await ContractItem.findAll({
    where: { ContractId: contractId },
    order: [["SortOrder", "ASC"], ["Id", "ASC"]],
    transaction
  });
  if (items.length === 0) {
    throw new BadRequestError("Le contrat n'a aucune ligne à facturer.");
  }
  return items;
};

/** (Ré)écrit les lignes d'une facture et recalcule sous-total, taxes et total. */
const writeLines = async (invoice, items, transaction) => {
  const totals = computeTotals(items);

  await InvoiceLine.destroy({ where: { InvoiceId: invoice.Id }, transaction });
  await InvoiceLine.bulkCreate(
    totals.lines.map((line) => ({ ...line, InvoiceId: invoice.Id })),
    { transaction }
  );

  invoice.Subtotal = totals.subtotal;
  invoice.TpsAmount = totals.tps;
  invoice.TvqAmount = totals.tvq;
  invoice.Amount = totals.total;
  await invoice.save({ transaction });
  return invoice;
};

const applyContractItems = async (invoice, contractId, transaction) =>
  writeLines(invoice, await loadContractItems(contractId, transaction), transaction);

/**
 * Génère la facture brouillon d'un contrat à partir de ses lignes.
 * Refuse s'il existe déjà une facture non annulée (une facture par contrat).
 * S'exécute dans la transaction de l'appelant si fournie.
 */
export const createInvoiceFromContract = async (contractId, { transaction, replacesInvoiceId = null, notes = null, audit = null } = {}) => {
  const run = async (t) => {
    const contract = await Contract.findByPk(contractId, { transaction: t });
    if (!contract) {
      throw new NotFoundError("Contrat introuvable.");
    }

    const active = await getActiveInvoiceForContract(contractId, t);
    if (active) {
      throw new ConflictError(`Le contrat ${contract.Reference} a déjà une facture en cours (${active.InvoiceNumber}).`);
    }

    const invoice = await Invoice.create(
      {
        Type: INVOICE_TYPE.CONTRACT,
        ClientId: contract.ClientId,
        ContractId: contractId,
        InvoiceNumber: await buildInvoiceNumber(new Date().getFullYear(), t),
        Amount: 0,
        Status: INVOICE_STATUS.DRAFT,
        ReplacesInvoiceId: replacesInvoiceId,
        Notes: notes
      },
      { transaction: t }
    );
    await applyContractItems(invoice, contractId, t);
    // Versements : l'échéance suit le premier versement non payé
    await syncInvoiceWithInstallments(invoice, { today: today(), transaction: t });

    await track(audit, invoice, { action: HISTORY_ACTION.INVOICE_CREATED, summary: `Montant à payer établi (N° ${invoice.InvoiceNumber}, ${formatMoney(invoice.Amount)}).` }, t);
    logger.info(`Facture créée | ${invoice.InvoiceNumber} - contrat ${contract.Reference} - ${invoice.Amount}$ TTC`);
    return invoice;
  };

  return transaction ? run(transaction) : sequelize.transaction(run);
};

/**
 * Facture de service : travaux ponctuels hors contrat (ex. déneigement de
 * toiture en mars). Lignes saisies à la main, brouillon modifiable jusqu'à l'envoi.
 */
export const createServiceInvoice = async ({ clientId, items, notes, dueDate }, { audit = null } = {}) => {
  if (!clientId) {
    throw new BadRequestError("clientId est requis.");
  }
  const lines = normalizeLineItems(items);

  return sequelize.transaction(async (transaction) => {
    const client = await Client.findByPk(clientId, { transaction });
    if (!client) {
      throw new NotFoundError("Client introuvable.");
    }
    const invoice = await Invoice.create(
      {
        Type: INVOICE_TYPE.SERVICE,
        ClientId: client.Id,
        ContractId: null,
        InvoiceNumber: await buildInvoiceNumber(new Date().getFullYear(), transaction),
        Amount: 0,
        Status: INVOICE_STATUS.DRAFT,
        DueDate: dueDate || null,
        Notes: notes || null
      },
      { transaction }
    );
    await writeLines(invoice, lines, transaction);
    await track(audit, invoice, { action: HISTORY_ACTION.INVOICE_CREATED, summary: `Facture créée (N° ${invoice.InvoiceNumber}, ${formatMoney(invoice.Amount)}).` }, transaction);
    logger.info(`Facture de service créée | ${invoice.InvoiceNumber} - client #${client.ClientNumber} - ${invoice.Amount}$ TTC`);
    return invoice;
  });
};

/**
 * Réaligne le paiement d'un contrat sur les lignes actuelles du contrat :
 * brouillon, ou déjà envoyé au client (même numéro, dates d'émission et
 * conditions conservées ; on propose ensuite de renvoyer le contrat).
 * Un paiement payé ou annulé ne se modifie plus.
 */
export const refreshFromContract = async (invoice, transaction) => {
  if (!INVOICE_EDITABLE_STATUSES.includes(invoice.Status)) {
    throw new ConflictError(`La facture ${invoice.InvoiceNumber} est ${invoice.Status === INVOICE_STATUS.PAID ? "payée" : "annulée"} : elle ne peut plus être modifiée.`);
  }
  const previousAmount = invoice.Amount;
  await applyContractItems(invoice, invoice.ContractId, transaction);
  logger.info(`Facture mise à jour depuis le contrat | ${invoice.InvoiceNumber} (${invoice.Status}) - ${previousAmount}$ → ${invoice.Amount}$ TTC`);
  return invoice;
};

const assertCancellable = (invoice) => {
  if (invoice.Status === INVOICE_STATUS.CANCELLED) {
    throw new ConflictError(`La facture ${invoice.InvoiceNumber} est déjà annulée.`);
  }
  if (invoice.Status === INVOICE_STATUS.PAID) {
    throw new ConflictError(`La facture ${invoice.InvoiceNumber} est payée : elle ne peut pas être annulée.`);
  }
};

const markCancelled = async (invoice, transaction) => {
  invoice.Status = INVOICE_STATUS.CANCELLED;
  invoice.CancelledAt = today();
  await invoice.save({ transaction });
  logger.info(`Facture annulée | ${invoice.InvoiceNumber}`);
  return invoice;
};

/**
 * Annule une facture envoyée et en génère une nouvelle (brouillon) à partir
 * des lignes actuelles du contrat. L'ancienne garde son numéro, statut annulé.
 */
export const replaceInvoice = async (id, { transaction, audit = null } = {}) => {
  const run = async (t) => {
    const invoice = await Invoice.findByPk(id, { transaction: t });
    if (!invoice) {
      throw new NotFoundError("Facture introuvable.");
    }
    if (invoice.Type !== INVOICE_TYPE.CONTRACT) {
      throw new BadRequestError("Seul le montant d'un contrat se remplace. Pour une facture de service, annulez-la et créez-en une nouvelle.");
    }
    assertCancellable(invoice);
    await markCancelled(invoice, t);
    const replacement = await createInvoiceFromContract(invoice.ContractId, {
      transaction: t,
      replacesInvoiceId: invoice.Id,
      notes: `Remplace ${invoice.InvoiceNumber}`
    });
    await track(audit, invoice, {
      action: HISTORY_ACTION.INVOICE_REPLACED,
      summary: `Montant N° ${invoice.InvoiceNumber} annulé et remplacé par le N° ${replacement.InvoiceNumber} (${formatMoney(replacement.Amount)}).`
    }, t);
    return replacement;
  };

  return transaction ? run(transaction) : sequelize.transaction(run);
};

/**
 * Modifie une facture tant qu'elle n'est ni payée ni annulée, même envoyée
 * (même numéro ; on la renvoie au client au besoin). Les lignes ne se
 * modifient ici que pour une facture de SERVICE (celles d'un contrat suivent
 * le contrat). Les notes internes restent toujours modifiables.
 */
export const updateInvoice = async (id, { dueDate, notes, items }, { audit = null } = {}) => {
  const invoice = await getInvoiceById(id);
  const before = audit ? await invoiceSnapshot(invoice) : null;
  const assertEditable = () => {
    if (!INVOICE_EDITABLE_STATUSES.includes(invoice.Status)) {
      throw new ConflictError(`La facture ${invoice.InvoiceNumber} est ${invoice.Status === INVOICE_STATUS.PAID ? "payée" : "annulée"} : elle ne peut plus être modifiée.`);
    }
  };

  if (items !== undefined) {
    if (invoice.Type !== INVOICE_TYPE.SERVICE) {
      throw new BadRequestError("Les lignes d'une facture de contrat se modifient depuis le contrat.");
    }
    assertEditable();
    const lines = normalizeLineItems(items);
    await sequelize.transaction((transaction) => writeLines(invoice, lines, transaction));
  }

  if (dueDate !== undefined) {
    if (invoice.Status !== INVOICE_STATUS.DRAFT) {
      assertEditable();
      if (invoice.Type === INVOICE_TYPE.CONTRACT) {
        throw new BadRequestError("L'échéance d'un contrat envoyé suit ses versements : modifiez-la depuis le contrat.");
      }
      if (!dueDate) {
        throw new BadRequestError("Une facture envoyée doit garder une échéance.");
      }
      // Échéance repoussée ou avancée : le retard se recalcule tout de suite
      invoice.Status = dueDate < today() ? INVOICE_STATUS.OVERDUE : INVOICE_STATUS.SENT;
    }
    invoice.DueDate = dueDate || null;
  }
  if (notes !== undefined) invoice.Notes = notes || null;

  await invoice.save();
  if (audit) {
    const changes = diffSnapshots(before, await invoiceSnapshot(invoice), INVOICE_HISTORY_LABELS);
    if (changes.length > 0) {
      await track(audit, invoice, {
        action: HISTORY_ACTION.INVOICE_UPDATED,
        summary: `${invoiceLabel(invoice)} N° ${invoice.InvoiceNumber} modifié${invoice.Type === INVOICE_TYPE.CONTRACT ? "" : "e"} : ${changes.map((change) => change.label.toLowerCase()).join(", ")}.`,
        changes
      });
    }
  }
  if (items !== undefined && invoice.Status !== INVOICE_STATUS.DRAFT) {
    logger.info(`Facture envoyée modifiée | ${invoice.InvoiceNumber} - ${invoice.Amount}$ TTC`);
  }
  return invoice;
};

/** Échéance appliquée à l'envoi : celle demandée, sinon celle du brouillon, sinon délai par défaut. */
/** Paiement émis au client (première sortie, sans courriel) : date d'émission et conditions figées. */
export const markIssued = async (invoice, { transaction } = {}) => {
  if (invoice.Status !== INVOICE_STATUS.DRAFT) return invoice;
  invoice.Status = INVOICE_STATUS.SENT;
  invoice.IssuedAt = today();
  await freezeTerms(invoice);
  await invoice.save({ transaction });
  return invoice;
};

export const resolveDueDate = (invoice, dueDate) => dueDate || invoice.DueDate || addDays(DEFAULT_PAYMENT_TERMS_DAYS);

/** Fige les conditions actuelles (Paramètres › Contrat) sur le paiement d'un contrat qui part chez le client. */
const freezeTerms = async (invoice) => {
  if (invoice.Type === INVOICE_TYPE.CONTRACT && !invoice.TermsSnapshot) {
    invoice.TermsSnapshot = (await getContractTerms()).values;
  }
};

export const sendInvoice = async (id, { dueDate, sentToEmail = null, audit = null } = {}) => {
  const invoice = await getInvoiceById(id);
  if (invoice.Status !== INVOICE_STATUS.DRAFT) {
    throw new ConflictError(`La facture ${invoice.InvoiceNumber} n'est pas un brouillon.`);
  }
  invoice.Status = INVOICE_STATUS.SENT;
  invoice.IssuedAt = today();
  invoice.DueDate = resolveDueDate(invoice, dueDate);
  invoice.SentToEmail = sentToEmail;
  await freezeTerms(invoice);
  await invoice.save();
  // Avec versements, l'échéance est celle du prochain versement, pas celle demandée
  await syncInvoiceWithInstallments(invoice, { today: today() });
  await track(audit, invoice, {
    action: HISTORY_ACTION.INVOICE_MARKED_SENT,
    summary: `${invoice.Type === INVOICE_TYPE.CONTRACT ? "Contrat marqué envoyé au client" : `Facture N° ${invoice.InvoiceNumber} marquée envoyée`} sans courriel (échéance ${invoice.DueDate}).`
  });
  logger.info(`Facture marquée envoyée | ${invoice.InvoiceNumber}${sentToEmail ? ` | par courriel à ${sentToEmail}` : ""}`);
  return invoice;
};

export const markPaid = async (id, { audit = null } = {}) => {
  const invoice = await getInvoiceById(id);
  if (invoice.Status === INVOICE_STATUS.PAID || invoice.Status === INVOICE_STATUS.CANCELLED) {
    throw new ConflictError(`La facture ${invoice.InvoiceNumber} est déjà ${invoice.Status === INVOICE_STATUS.PAID ? "payée" : "annulée"}.`);
  }
  // Payée directement depuis un brouillon (ex. comptant) : elle est émise aujourd'hui.
  if (!invoice.IssuedAt) invoice.IssuedAt = today();
  await freezeTerms(invoice);
  await sequelize.transaction(async (transaction) => {
    // Versements restants : reçus aujourd'hui avec le reste
    if (invoice.Type === INVOICE_TYPE.CONTRACT) {
      await markAllInstallmentsPaid(invoice, { today: today(), transaction });
    }
    invoice.Status = INVOICE_STATUS.PAID;
    invoice.PaidAt = today();
    await invoice.save({ transaction });
    await track(audit, invoice, { action: HISTORY_ACTION.INVOICE_PAID, summary: `${invoiceLabel(invoice)} N° ${invoice.InvoiceNumber} marqué${invoice.Type === INVOICE_TYPE.CONTRACT ? "" : "e"} payé${invoice.Type === INVOICE_TYPE.CONTRACT ? "" : "e"} (${formatMoney(invoice.Amount)}).` }, transaction);
  });
  logger.info(`Facture marquée payée | ${invoice.InvoiceNumber}`);
  return invoice;
};

export const cancelInvoice = async (id, { transaction, audit = null } = {}) => {
  const invoice = await Invoice.findByPk(id, { transaction });
  if (!invoice) {
    throw new NotFoundError("Facture introuvable.");
  }
  assertCancellable(invoice);
  await markCancelled(invoice, transaction);
  await track(audit, invoice, { action: HISTORY_ACTION.INVOICE_CANCELLED, summary: `${invoiceLabel(invoice)} N° ${invoice.InvoiceNumber} annulé${invoice.Type === INVOICE_TYPE.CONTRACT ? "" : "e"} (${formatMoney(invoice.Amount)}).` }, transaction);
  return invoice;
};
