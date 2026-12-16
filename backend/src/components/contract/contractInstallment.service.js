import db from "../../../models/index.js";
import { BadRequestError, ConflictError } from "../../errors/Errors.js";
import { INSTALLMENT_LIMITS, SEASON_FIRST_MONTH } from "./contract.constants.js";
import { INVOICE_STATUS, INVOICE_TYPE } from "../invoice/invoice.constants.js";
import { fromCents, toCents } from "../invoice/invoice.money.js";

/**
 * Versements (paiements partiels) d'un contrat.
 *
 * Le contrat garde UN paiement (Invoice type contract) : les versements en
 * découpent le montant par date. L'échéance du paiement (DueDate) suit le
 * prochain versement non payé, ce qui garde la liste des contrats, la page
 * Factures et le passage automatique « en retard » (cron) sans changement.
 * Le paiement passe à « payé » quand le dernier versement est reçu.
 *
 * Une facture de service peut aussi se payer en versements : ils sont alors
 * rattachés à la facture (InvoiceId) au lieu du contrat. Les fonctions qui
 * reçoivent un `owner` acceptent { ContractId } ou { InvoiceId }.
 */

const { ContractInstallment } = db;

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
/** Jours par mois (février à 28 : le calendrier par défaut revient chaque année). */
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const FULL_BASIS_POINTS = INSTALLMENT_LIMITS.TOTAL_PERCENT * 100;

const pad = (value) => String(value).padStart(2, "0");

/** Pourcentages en centièmes entiers : additionner 33,33 + 33,33 + 33,34 sans flottants. */
const toBasisPoints = (value) => Math.round(Number(value) * 100);
const formatPercent = (basisPoints) => `${String(basisPoints / 100).replace(".", ",")} %`;

const isRealDate = (value) => {
  if (!DATE_ONLY.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

const parsePercent = (raw, label) => {
  const number = Number(raw);
  if (raw === undefined || raw === null || raw === "" || !Number.isFinite(number)) {
    throw new BadRequestError(`${label} : pourcentage manquant ou invalide.`);
  }
  if (number <= 0 || number > INSTALLMENT_LIMITS.TOTAL_PERCENT) {
    throw new BadRequestError(`${label} : le pourcentage doit être plus grand que 0 et au plus 100.`);
  }
  return toBasisPoints(number) / 100;
};

const assertCount = (rows) => {
  if (!Array.isArray(rows)) {
    throw new BadRequestError("Les versements doivent être une liste.");
  }
  if (rows.length > INSTALLMENT_LIMITS.MAX_COUNT) {
    throw new BadRequestError(`Au plus ${INSTALLMENT_LIMITS.MAX_COUNT} versements.`);
  }
};

const assertFullTotal = (percents) => {
  if (percents.length === 0) return;
  const total = percents.reduce((sum, percent) => sum + toBasisPoints(percent), 0);
  if (total !== FULL_BASIS_POINTS) {
    throw new BadRequestError(`La somme des versements doit faire 100 % (actuellement ${formatPercent(total)}).`);
  }
};

/** Année d'une date mois/jour dans une saison : juillet-décembre = début de saison, janvier-juin = année suivante. */
const seasonYearFor = (month, seasonStartYear) => (month >= SEASON_FIRST_MONTH ? seasonStartYear : seasonStartYear + 1);

/** Ordre chronologique dans une saison (octobre avant janvier). */
const seasonOrder = ({ month, day }) => (month >= SEASON_FIRST_MONTH ? month : month + 12) * 100 + day;

/**
 * Calendrier par défaut (Paramètres › Versements) : [{ month, day, percent }].
 * Liste vide = paiement unique. Retourne la liste validée, en ordre de saison.
 */
export const normalizePaymentSchedule = (input) => {
  assertCount(input);
  const rows = input.map((row, index) => {
    const label = `Versement ${index + 1}`;
    const month = Number(row?.month);
    const day = Number(row?.day);
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      throw new BadRequestError(`${label} : mois invalide.`);
    }
    if (!Number.isInteger(day) || day < 1 || day > DAYS_IN_MONTH[month - 1]) {
      throw new BadRequestError(`${label} : jour invalide pour ce mois.`);
    }
    return { month, day, percent: parsePercent(row?.percent, label) };
  });
  assertFullTotal(rows.map((row) => row.percent));

  rows.sort((a, b) => seasonOrder(a) - seasonOrder(b));
  for (let i = 1; i < rows.length; i++) {
    if (seasonOrder(rows[i]) === seasonOrder(rows[i - 1])) {
      throw new BadRequestError("Deux versements tombent à la même date.");
    }
  }
  return rows;
};

/**
 * Calendrier par défaut → dates réelles d'une saison (2026 : 15 oct. 2026, 15 janv. 2027).
 * `notBefore` (AAAA-MM-JJ) : un contrat signé après une date du calendrier paie ces
 * versements dès la signature ; ils sont regroupés en un seul versement à cette date.
 */
export const installmentsFromSchedule = (schedule, seasonStartYear, { notBefore = null } = {}) => {
  const rows = [];
  for (const { month, day, percent } of schedule) {
    let dueDate = `${seasonYearFor(month, Number(seasonStartYear))}-${pad(month)}-${pad(day)}`;
    if (notBefore && dueDate < notBefore) dueDate = notBefore;
    const sameDay = rows.find((row) => row.DueDate === dueDate);
    if (sameDay) sameDay.Percent = (toBasisPoints(sameDay.Percent) + toBasisPoints(percent)) / 100;
    else rows.push({ DueDate: dueDate, Percent: percent });
  }
  return rows.map((row, index) => ({ ...row, SortOrder: index }));
};

/** Versements saisis sur un contrat : [{ Id?, DueDate, Percent }], triés par date. Liste vide = paiement unique. */
export const normalizeContractInstallments = (input) => {
  assertCount(input);
  const rows = input.map((row, index) => {
    const label = `Versement ${index + 1}`;
    const dueDate = String(row?.DueDate ?? "").slice(0, 10);
    if (!isRealDate(dueDate)) {
      throw new BadRequestError(`${label} : date invalide (format AAAA-MM-JJ).`);
    }
    const id = row?.Id === undefined || row?.Id === null || row?.Id === "" ? null : Number(row.Id);
    return { Id: id, DueDate: dueDate, Percent: parsePercent(row?.Percent, label) };
  });
  assertFullTotal(rows.map((row) => row.Percent));
  return rows.sort((a, b) => a.DueDate.localeCompare(b.DueDate));
};

/** Propriétaire des versements d'un paiement : la facture de service elle-même, ou le contrat. */
export const installmentOwner = (invoice) =>
  invoice.Type === INVOICE_TYPE.SERVICE ? { InvoiceId: invoice.Id } : { ContractId: invoice.ContractId };

export const loadInstallmentsFor = (owner, transaction) =>
  ContractInstallment.findAll({
    where: owner,
    order: [["DueDate", "ASC"], ["SortOrder", "ASC"], ["Id", "ASC"]],
    transaction
  });

export const loadInstallments = (contractId, transaction) => loadInstallmentsFor({ ContractId: contractId }, transaction);

/**
 * Montant de chaque versement (chaîne "123.45"), dans l'ordre reçu.
 *  - Payé : le montant reçu, figé.
 *  - Non payé : sa part du total (pourcentage, le dernier versement prend
 *    l'arrondi), corrigée de l'écart entre ce qui reste à payer et ces parts.
 * Tant que les versements reçus correspondent à leur part, l'écart est nul et
 * les montants affichés ne bougent pas. Si le montant du contrat est corrigé
 * après un versement, l'écart se répartit au prorata sur les versements restants.
 */
export const computeInstallmentAmounts = (installments, total) => {
  const totalCents = toCents(total);
  const allBasisPoints = installments.reduce((sum, row) => sum + toBasisPoints(row.Percent), 0);
  const share = shareCents(installments.map((row) => toBasisPoints(row.Percent)), allBasisPoints, totalCents);

  const paidCents = installments.filter((row) => row.PaidAt).reduce((sum, row) => sum + toCents(row.PaidAmount ?? 0), 0);
  const remaining = Math.max(totalCents - paidCents, 0);
  const unpaidIndexes = installments.map((row, index) => (row.PaidAt ? -1 : index)).filter((index) => index >= 0);
  const nominalUnpaid = unpaidIndexes.reduce((sum, index) => sum + share[index], 0);
  const unpaidBasisPoints = unpaidIndexes.map((index) => toBasisPoints(installments[index].Percent));
  const correction = shareCents(unpaidBasisPoints, unpaidBasisPoints.reduce((sum, bp) => sum + bp, 0), remaining - nominalUnpaid);

  const unpaidCents = new Map(unpaidIndexes.map((index, i) => [index, share[index] + correction[i]]));
  return installments.map((row, index) => fromCents(row.PaidAt ? toCents(row.PaidAmount ?? 0) : unpaidCents.get(index)));
};

/** Répartit `cents` au prorata des poids ; le dernier prend l'arrondi pour que la somme soit exacte. */
const shareCents = (weights, totalWeight, cents) => {
  let allocated = 0;
  return weights.map((weight, index) => {
    const part = index === weights.length - 1
      ? cents - allocated
      : totalWeight > 0 ? Math.round((cents * weight) / totalWeight) : 0;
    allocated += part;
    return part;
  });
};

/** Versements en objets simples, avec leur montant calculé (`Amount`), pour l'API et les documents. */
export const attachAmounts = (installments, total) => {
  const amounts = computeInstallmentAmounts(installments, total);
  return installments.map((row, index) => ({
    ...(typeof row.get === "function" ? row.get({ plain: true }) : row),
    Amount: amounts[index]
  }));
};

/**
 * Aligne le paiement du contrat sur ses versements :
 *  - tous payés → paiement « payé » (date du dernier versement reçu) ;
 *  - sinon échéance = prochain versement non payé ; un paiement émis
 *    redevient « envoyé » ou « en retard » selon cette date.
 * Sans versement (paiement unique), le paiement n'est pas touché.
 */
export const syncInvoiceWithInstallments = async (invoice, { today, transaction }) => {
  if (!invoice || invoice.Status === INVOICE_STATUS.CANCELLED) return invoice;
  const installments = await loadInstallmentsFor(installmentOwner(invoice), transaction);
  if (installments.length === 0) return invoice;

  const next = installments.find((row) => !row.PaidAt);
  if (!next) {
    invoice.Status = INVOICE_STATUS.PAID;
    invoice.PaidAt = installments.map((row) => row.PaidAt).sort().at(-1);
    if (!invoice.IssuedAt) invoice.IssuedAt = today;
  } else {
    invoice.DueDate = next.DueDate;
    invoice.PaidAt = null;
    if (invoice.Status !== INVOICE_STATUS.DRAFT) {
      invoice.Status = next.DueDate < today ? INVOICE_STATUS.OVERDUE : INVOICE_STATUS.SENT;
    }
  }
  await invoice.save({ transaction });
  return invoice;
};

/** Paiement reçu en entier (bouton « Marquer payé ») : chaque versement restant est reçu aujourd'hui, à son montant. */
export const markAllInstallmentsPaid = async (invoice, { today, transaction }) => {
  const installments = await loadInstallmentsFor(installmentOwner(invoice), transaction);
  const amounts = computeInstallmentAmounts(installments, invoice.Amount);
  for (const [index, row] of installments.entries()) {
    if (row.PaidAt) continue;
    row.PaidAt = today;
    row.PaidAmount = amounts[index];
    await row.save({ transaction });
  }
};

/**
 * Remplace le calendrier d'un contrat. Un versement déjà payé est conservé
 * tel quel : il doit être renvoyé avec son Id, sans changer sa date ni sa part.
 */
export const replaceInstallments = (contractId, input, transaction) =>
  replaceInstallmentsFor({ ContractId: contractId }, input, transaction);

export const replaceInstallmentsFor = async (owner, input, transaction) => {
  const rows = normalizeContractInstallments(input);
  const existing = await loadInstallmentsFor(owner, transaction);
  const paid = existing.filter((row) => row.PaidAt);

  for (const row of paid) {
    const kept = rows.find((candidate) => candidate.Id === row.Id);
    if (!kept) {
      throw new ConflictError(`Le versement du ${row.DueDate} est payé : il ne peut pas être retiré.`);
    }
    if (kept.DueDate !== row.DueDate || toBasisPoints(kept.Percent) !== toBasisPoints(row.Percent)) {
      throw new ConflictError(`Le versement du ${row.DueDate} est payé : sa date et sa part ne se modifient plus.`);
    }
  }

  const paidIds = new Set(paid.map((row) => row.Id));
  await ContractInstallment.destroy({ where: { ...owner, PaidAt: null }, transaction });
  for (const [index, row] of rows.entries()) {
    if (row.Id !== null && paidIds.has(row.Id)) {
      await ContractInstallment.update({ SortOrder: index }, { where: { Id: row.Id }, transaction });
    } else {
      await ContractInstallment.create({ ...owner, DueDate: row.DueDate, Percent: row.Percent, SortOrder: index }, { transaction });
    }
  }
};

/** Crée les versements d'un nouveau contrat (déjà validés). */
export const createInstallments = (contractId, rows, transaction) =>
  ContractInstallment.bulkCreate(
    rows.map((row, index) => ({ ContractId: contractId, DueDate: row.DueDate, Percent: row.Percent, SortOrder: index })),
    { transaction }
  );
