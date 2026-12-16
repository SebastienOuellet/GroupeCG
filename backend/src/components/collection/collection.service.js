import db from "../../../models/index.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../errors/Errors.js";
import { logger } from "../../config/logger.js";
import { CONTRACT_STATUS } from "../contract/contract.constants.js";
import { INVOICE_STATUS, INVOICE_TYPE } from "../invoice/invoice.constants.js";
import { attachAmounts, loadInstallments } from "../contract/contractInstallment.service.js";
import * as invoiceService from "../invoice/invoice.service.js";
import { getPaymentReminderSettings } from "../setting/setting.service.js";
import { buildPaymentReminderEmail } from "../../documents/paymentReminderEmail.js";
import { formatMoney } from "../../documents/contractPdf.js";
import { getContractEmailProvider, isContractEmailLive } from "../../notifications/providerFactory.js";
import { REMINDER_ORIGIN, SUSPENSION_REASON_MAX_LENGTH } from "./collection.constants.js";
import { recordHistory } from "../history/history.service.js";
import { HISTORY_ACTION } from "../history/history.constants.js";

const { Contract, Client, ServiceAddress, Route, Invoice, sequelize, Sequelize } = db;
const { Op } = Sequelize;

const DAY_MS = 24 * 60 * 60 * 1000;

const toCents = (value) => Math.round(Number(value || 0) * 100);
const fromCents = (cents) => (cents / 100).toFixed(2);

/** Jours entre deux dates AAAA-MM-JJ (b - a). */
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

const contractInclude = [
  { model: Client, as: "Client" },
  { model: ServiceAddress, as: "ServiceAddress" },
  { model: Route, as: "Route", attributes: ["Id", "Name"] }
];

/** Rappels déjà envoyés pour l'échéance actuelle (le compteur repart à 0 quand l'échéance change). */
const currentReminders = (invoice) =>
  invoice.ReminderDueDate && invoice.ReminderDueDate === invoice.DueDate
    ? { count: invoice.ReminderCount ?? 0, lastAt: invoice.LastReminderAt ?? null }
    : { count: 0, lastAt: null };

/**
 * Situation de paiement d'un contrat :
 *  - amountDue : ce qui est échu et non payé (versements échus, ou le paiement unique),
 *  - balance   : tout ce qui reste à payer,
 *  - daysLate  : jours depuis l'échéance manquée la plus ancienne.
 */
const paymentSituation = async (contract, invoice, today) => {
  if (!invoice) {
    return { overdue: false, amountDue: "0.00", balance: "0.00", daysLate: 0, dueDate: null };
  }
  const paid = invoice.Status === INVOICE_STATUS.PAID;
  const installments = attachAmounts(await loadInstallments(contract.Id), invoice.Amount);
  const unpaid = installments.filter((row) => !row.PaidAt);
  let balanceCents = paid ? 0 : toCents(invoice.Amount);
  let dueCents = balanceCents;
  if (!paid && installments.length > 0) {
    balanceCents = unpaid.reduce((sum, row) => sum + toCents(row.Amount), 0);
    dueCents = unpaid.filter((row) => row.DueDate < today).reduce((sum, row) => sum + toCents(row.Amount), 0);
  }
  const overdue = invoice.Status === INVOICE_STATUS.OVERDUE;
  return {
    overdue,
    amountDue: fromCents(overdue ? dueCents : 0),
    balance: fromCents(balanceCents),
    daysLate: overdue && invoice.DueDate ? Math.max(daysBetween(invoice.DueDate, today), 0) : 0,
    dueDate: invoice.DueDate ?? null
  };
};

const summarize = async (contract, invoice, today) => {
  const reminders = invoice ? currentReminders(invoice) : { count: 0, lastAt: null };
  return {
    Contract: contract.toJSON(),
    Invoice: invoice
      ? { Id: invoice.Id, InvoiceNumber: invoice.InvoiceNumber, Status: invoice.Status, Amount: invoice.Amount, DueDate: invoice.DueDate, IssuedAt: invoice.IssuedAt }
      : null,
    ...(await paymentSituation(contract, invoice, today)),
    suspended: Boolean(contract.ServiceSuspendedAt),
    hasEmail: Boolean(contract.Client?.Email?.trim()),
    remindersSent: reminders.count,
    lastReminderAt: reminders.lastAt
  };
};

/**
 * Contrats à suivre : paiement en souffrance, ou service suspendu (pour
 * pouvoir le reprendre une fois payé). Les contrats annulés n'y sont pas.
 * Les plus en retard en premier.
 */
export const getCollectionList = async () => {
  const today = invoiceService.today();
  const overdueInvoices = await Invoice.findAll({
    where: { Type: INVOICE_TYPE.CONTRACT, Status: INVOICE_STATUS.OVERDUE, ContractId: { [Op.ne]: null } }
  });
  const suspended = await Contract.findAll({ where: { ServiceSuspendedAt: { [Op.ne]: null } }, attributes: ["Id"] });
  const ids = [...new Set([...overdueInvoices.map((invoice) => invoice.ContractId), ...suspended.map((row) => row.Id)])];
  if (ids.length === 0) return [];

  const contracts = await Contract.findAll({
    where: { Id: ids, Status: { [Op.ne]: CONTRACT_STATUS.CANCELLED } },
    include: contractInclude
  });
  const items = [];
  for (const contract of contracts) {
    const invoice = await invoiceService.getActiveInvoiceForContract(contract.Id);
    items.push(await summarize(contract, invoice, today));
  }
  return items.sort((a, b) => b.daysLate - a.daysLate || a.Contract.Reference.localeCompare(b.Contract.Reference));
};

/** Situation d'un contrat (fiche contrat › Impayé). */
export const getContractCollection = async (contractId) => {
  const contract = await Contract.findByPk(contractId, { include: contractInclude });
  if (!contract) {
    throw new NotFoundError("Contrat introuvable.");
  }
  const invoice = await invoiceService.getActiveInvoiceForContract(contract.Id);
  return summarize(contract, invoice, invoiceService.today());
};

/**
 * Envoie un rappel de paiement par courriel pour un contrat en souffrance.
 * Même fournisseur que l'envoi du contrat (CONTRACT_EMAIL_DRY_RUN respecté).
 * Le compteur de rappels est tenu par échéance.
 */
export const sendPaymentReminder = async (contractId, { origin = REMINDER_ORIGIN.MANUAL, actor = null } = {}) => {
  const contract = await Contract.findByPk(contractId, { include: contractInclude });
  if (!contract) {
    throw new NotFoundError("Contrat introuvable.");
  }
  if (contract.Status === CONTRACT_STATUS.CANCELLED) {
    throw new ConflictError("Ce contrat est annulé.");
  }
  const invoice = await invoiceService.getActiveInvoiceForContract(contract.Id);
  if (!invoice || invoice.Status !== INVOICE_STATUS.OVERDUE) {
    throw new ConflictError("Ce contrat n'a pas de paiement en souffrance.");
  }
  const to = contract.Client?.Email?.trim();
  if (!to) {
    throw new BadRequestError("Ce client n'a pas d'adresse courriel. Ajoutez-la sur sa fiche, ou communiquez avec lui par téléphone.");
  }

  const today = invoiceService.today();
  const situation = await paymentSituation(contract, invoice, today);
  const email = buildPaymentReminderEmail({ contract, invoice, amountDue: situation.amountDue, dueDate: invoice.DueDate, balance: situation.balance });
  await getContractEmailProvider().send({ to, ...email });

  const { count } = currentReminders(invoice);
  invoice.ReminderCount = count + 1;
  invoice.LastReminderAt = new Date();
  invoice.ReminderDueDate = invoice.DueDate;
  await invoice.save();
  await recordHistory({
    contractId: contract.Id,
    invoiceId: invoice.Id,
    action: HISTORY_ACTION.PAYMENT_REMINDER_SENT,
    summary: `Rappel de paiement ${origin === REMINDER_ORIGIN.AUTOMATIC ? "automatique " : ""}envoyé à ${to} : ${formatMoney(situation.amountDue)} échus depuis le ${invoice.DueDate} (rappel n° ${invoice.ReminderCount})`,
    actor: origin === REMINDER_ORIGIN.AUTOMATIC ? null : actor
  });
  logger.info(`Rappel de paiement ${origin === REMINDER_ORIGIN.AUTOMATIC ? "automatique" : "manuel"} | ${contract.Reference} → ${to} | rappel #${invoice.ReminderCount} pour l'échéance ${invoice.DueDate}`);

  return { sentTo: to, dryRun: !isContractEmailLive(), situation: await getContractCollection(contract.Id) };
};

/**
 * Tâche quotidienne : rappels automatiques, seulement si l'admin les a activés
 * (Paramètres › Rappels, désactivés par défaut). Pour chaque paiement en
 * souffrance : premier rappel `firstDelayDays` jours après l'échéance, puis
 * tous les `repeatEveryDays` jours, au plus `maxReminders` par échéance.
 */
export const runPaymentReminders = async ({ now = new Date() } = {}) => {
  const { values: settings } = await getPaymentReminderSettings();
  if (!settings.enabled) {
    return { enabled: false, sent: 0, skipped: 0 };
  }
  const today = invoiceService.today();
  const invoices = await Invoice.findAll({
    where: { Type: INVOICE_TYPE.CONTRACT, Status: INVOICE_STATUS.OVERDUE, ContractId: { [Op.ne]: null } },
    include: [{ model: Contract, as: "Contract", include: [{ model: Client, as: "Client" }] }]
  });

  let sent = 0;
  let skipped = 0;
  for (const invoice of invoices) {
    const contract = invoice.Contract;
    if (!contract || contract.Status === CONTRACT_STATUS.CANCELLED || !invoice.DueDate) continue;
    if (daysBetween(invoice.DueDate, today) < settings.firstDelayDays) continue;
    const { count, lastAt } = currentReminders(invoice);
    if (count >= settings.maxReminders) continue;
    if (lastAt && now.getTime() - new Date(lastAt).getTime() < settings.repeatEveryDays * DAY_MS - DAY_MS / 2) continue;
    if (!contract.Client?.Email?.trim()) {
      skipped += 1;
      continue;
    }
    try {
      await sendPaymentReminder(contract.Id, { origin: REMINDER_ORIGIN.AUTOMATIC });
      sent += 1;
    } catch (error) {
      skipped += 1;
      logger.error(`Rappel de paiement échoué pour ${contract.Reference}: ${error.message}`);
    }
  }
  logger.info(`Rappels de paiement: ${sent} envoyé(s), ${skipped} sans courriel ou en échec.`);
  return { enabled: true, sent, skipped };
};

/**
 * Suspend le service d'un contrat actif (impayé ou autre motif, obligatoire) :
 * l'adresse est sautée par les tournées et ne reçoit plus les avis de passage.
 * `removeFromRoute` retire aussi l'adresse de sa route (ordre de passage) ;
 * la route est mémorisée pour l'y remettre à la reprise.
 */
export const suspendService = async (contractId, { reason, removeFromRoute = false, actor = null } = {}) => {
  const text = String(reason ?? "").trim();
  if (!text) {
    throw new BadRequestError("Indiquez le motif de la suspension.");
  }
  if (text.length > SUSPENSION_REASON_MAX_LENGTH) {
    throw new BadRequestError(`Le motif ne doit pas dépasser ${SUSPENSION_REASON_MAX_LENGTH} caractères.`);
  }
  await sequelize.transaction(async (transaction) => {
    const contract = await Contract.findByPk(contractId, { transaction });
    if (!contract) {
      throw new NotFoundError("Contrat introuvable.");
    }
    if (contract.Status !== CONTRACT_STATUS.ACTIVE) {
      throw new ConflictError("Seul un contrat actif peut être suspendu.");
    }
    if (contract.ServiceSuspendedAt) {
      throw new ConflictError(`Le service du contrat ${contract.Reference} est déjà suspendu.`);
    }
    contract.ServiceSuspendedAt = new Date();
    contract.ServiceSuspendedReason = text;
    if (removeFromRoute && contract.RouteId) {
      contract.SuspendedFromRouteId = contract.RouteId;
      contract.RouteId = null;
      contract.RouteSequence = null;
    }
    await contract.save({ transaction });
    await recordHistory({
      contractId: contract.Id,
      action: HISTORY_ACTION.SERVICE_SUSPENDED,
      summary: contract.SuspendedFromRouteId ? "Service suspendu, adresse retirée de sa route" : "Service suspendu",
      reason: text,
      actor
    }, transaction);
    logger.info(`Service suspendu | ${contract.Reference}${contract.SuspendedFromRouteId ? ` - retiré de la route #${contract.SuspendedFromRouteId}` : ""} | ${text}`);
  });
  return getContractCollection(contractId);
};

/**
 * Reprend le service. Une adresse retirée de sa route à la suspension y est
 * remise (« à placer » dans l'ordre de passage), si la route existe encore et
 * qu'aucune autre route n'a été choisie entre-temps.
 */
export const resumeService = async (contractId, { actor = null } = {}) => {
  let routeRestored = null;
  await sequelize.transaction(async (transaction) => {
    const contract = await Contract.findByPk(contractId, { transaction });
    if (!contract) {
      throw new NotFoundError("Contrat introuvable.");
    }
    if (!contract.ServiceSuspendedAt) {
      throw new ConflictError(`Le service du contrat ${contract.Reference} n'est pas suspendu.`);
    }
    if (contract.SuspendedFromRouteId && !contract.RouteId) {
      const route = await Route.findByPk(contract.SuspendedFromRouteId, { transaction });
      if (route?.IsActive) {
        contract.RouteId = route.Id;
        contract.RouteSequence = null;
        routeRestored = { Id: route.Id, Name: route.Name };
      }
    }
    contract.ServiceSuspendedAt = null;
    contract.ServiceSuspendedReason = null;
    contract.SuspendedFromRouteId = null;
    await contract.save({ transaction });
    await recordHistory({
      contractId: contract.Id,
      action: HISTORY_ACTION.SERVICE_RESUMED,
      summary: routeRestored ? `Service repris, adresse remise dans la route ${routeRestored.Name}` : "Service repris",
      actor
    }, transaction);
    logger.info(`Service repris | ${contract.Reference}${routeRestored ? ` - remis dans la route ${routeRestored.Name}` : ""}`);
  });
  return { ...(await getContractCollection(contractId)), routeRestored };
};
