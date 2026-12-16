import db from "../../../models/index.js";
import { BadRequestError } from "../../errors/Errors.js";
import { SYSTEM_ACTOR_NAME } from "./history.constants.js";

const { ChangeHistory } = db;

/** Valeur comparable et lisible : vide → null, nombres et dates en texte. */
const normalizeValue = (value) => {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  return text === "" ? null : text;
};

/**
 * Champs qui diffèrent entre deux instantanés { champ: valeur }.
 * `labels` : { champ: "Libellé affiché" } — seuls ces champs sont comparés, dans cet ordre.
 */
export const diffSnapshots = (before, after, labels) =>
  Object.entries(labels)
    .map(([field, label]) => ({ field, label, before: normalizeValue(before?.[field]), after: normalizeValue(after?.[field]) }))
    .filter((change) => change.before !== change.after);

const actorFields = (actor) => ({
  UserId: actor?.Id ?? null,
  UserName: actor ? (actor.Name?.trim() || actor.Email || null) : SYSTEM_ACTOR_NAME
});

/**
 * Ajoute une ligne à l'historique (dans la transaction de l'appelant si fournie).
 * `actor` : l'utilisateur connecté (req.user) ; absent = script ou tâche automatique.
 */
export const recordHistory = ({ contractId = null, invoiceId = null, action, summary, changes = null, reason = null, actor = null }, transaction) =>
  ChangeHistory.create(
    {
      ContractId: contractId,
      InvoiceId: invoiceId,
      Action: action,
      Summary: summary,
      Changes: changes && changes.length > 0 ? changes : null,
      Reason: reason,
      ...actorFields(actor)
    },
    { transaction }
  );

/** Historique d'un contrat ou d'une facture, le plus récent d'abord. */
export const getHistory = async ({ contractId, invoiceId } = {}) => {
  const where = {};
  if (contractId) where.ContractId = Number(contractId);
  if (invoiceId) where.InvoiceId = Number(invoiceId);
  if (Object.keys(where).length === 0) {
    throw new BadRequestError("contractId ou invoiceId est requis.");
  }
  return ChangeHistory.findAll({ where, order: [["createdAt", "DESC"], ["Id", "DESC"]] });
};
