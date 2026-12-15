import db from "../../../models/index.js";
import { logger } from "../../config/logger.js";
import { CONSENT_ACTIONS, PERSON_TYPES, SUPPRESSION_REASONS } from "./consent.constants.js";
import { ConflictError } from "../../errors/Errors.js";
import { CHANNELS } from "../notification/notification.constants.js";

const { ConsentLog, SuppressedContact, Client, Tenant, Sequelize } = db;
const { Op } = Sequelize;

const normalizePhone = (phone) => {
  const digits = String(phone || "").replace(/[^\d+]/g, "");
  if (!digits) return null;
  if (digits.startsWith("+")) return digits;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return digits;
};

/**
 * Filtre « même contact » pour Client/Tenant. Un téléphone peut être saisi sous
 * n'importe quel format (« (819) 555-1234 », « 819 555-1234 », « +18195551234 ») :
 * on compare les chiffres seulement, avec ou sans l'indicatif 1.
 */
const contactWhere = (channel, normalized) => {
  if (channel !== CHANNELS.SMS) return { Email: normalized };
  const digits = normalized.replace(/\D/g, "");
  const national = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  return Sequelize.where(
    Sequelize.fn("regexp_replace", Sequelize.col("Phone"), "\\D", "", "g"),
    { [Op.in]: [national, `1${national}`] }
  );
};

const normalizeEmail = (email) => String(email || "").trim().toLowerCase() || null;

export const normalizeAddress = (channel, address) =>
  channel === CHANNELS.SMS ? normalizePhone(address) : normalizeEmail(address);

const CONSENT_FIELDS = [
  { field: "SmsConsent", channel: CHANNELS.SMS, addressField: "Phone" },
  { field: "EmailConsent", channel: CHANNELS.EMAIL, addressField: "Email" }
];

/** Journal d'audit Loi 25 — append-only. */
export const logConsent = async ({ personType, personId, channel, address, action, method, actorUserId, ipAddress, metadata }) => {
  return ConsentLog.create({
    PersonType: personType || PERSON_TYPES.UNKNOWN,
    PersonId: personId || null,
    Channel: channel,
    Address: address,
    Action: action,
    Method: method,
    ActorUserId: actorUserId || null,
    IpAddress: ipAddress || null,
    Metadata: metadata || null
  });
};

/**
 * Journalise les changements de consentement d'une personne (Client ou
 * Tenant partagent les mêmes champs SmsConsent/EmailConsent/Phone/Email).
 * À appeler après avoir modifié et sauvegardé `person`, avec son état avant.
 */
export const logPersonConsentChanges = async (personType, person, previous, { method, actorUserId, ipAddress } = {}) => {
  for (const { field, channel, addressField } of CONSENT_FIELDS) {
    const address = person[addressField];
    if (!address) continue;
    const before = previous ? previous[field] : null;
    const after = person[field];
    if (before === after) continue;

    await logConsent({
      personType,
      personId: person.Id,
      channel,
      address: normalizeAddress(channel, address),
      action: after ? CONSENT_ACTIONS.GRANTED : CONSENT_ACTIONS.REVOKED,
      method,
      actorUserId,
      ipAddress
    });
  }
};

export const getConsentLogs = async ({ address } = {}) => {
  const where = {};
  if (address) {
    where.Address = { [Op.iLike]: `%${address}%` };
  }
  return ConsentLog.findAll({ where, order: [["createdAt", "DESC"]], limit: 200 });
};

export const isSuppressed = async (channel, address) => {
  const normalized = normalizeAddress(channel, address);
  if (!normalized) return false;
  const found = await SuppressedContact.findOne({ where: { Channel: channel, Address: normalized } });
  return !!found;
};

export const getSuppressedContacts = async () => {
  return SuppressedContact.findAll({ order: [["createdAt", "DESC"]] });
};

/**
 * Ajoute un contact à la liste de suppression et révoque le consentement
 * de tous les Clients/Tenants portant cette adresse. Idempotent.
 */
export const suppressContact = async ({ channel, address, reason, method, actorUserId, ipAddress }) => {
  const normalized = normalizeAddress(channel, address);
  if (!normalized) {
    return { suppressed: false, reason: "adresse invalide" };
  }

  await SuppressedContact.findOrCreate({
    where: { Channel: channel, Address: normalized },
    defaults: { Reason: reason }
  });

  const consentField = channel === CHANNELS.SMS ? "SmsConsent" : "EmailConsent";
  const where = contactWhere(channel, normalized);

  const clients = await Client.findAll({ where });
  for (const client of clients) {
    if (client[consentField]) {
      client[consentField] = false;
      await client.save();
      await logConsent({
        personType: PERSON_TYPES.CLIENT,
        personId: client.Id,
        channel,
        address: normalized,
        action: CONSENT_ACTIONS.REVOKED,
        method,
        actorUserId,
        ipAddress
      });
    }
  }

  const tenants = await Tenant.findAll({ where });
  for (const tenant of tenants) {
    if (tenant[consentField]) {
      tenant[consentField] = false;
      await tenant.save();
      await logConsent({
        personType: PERSON_TYPES.TENANT,
        personId: tenant.Id,
        channel,
        address: normalized,
        action: CONSENT_ACTIONS.REVOKED,
        method,
        actorUserId,
        ipAddress
      });
    }
  }

  if (clients.length === 0 && tenants.length === 0) {
    await logConsent({
      personType: PERSON_TYPES.UNKNOWN,
      channel,
      address: normalized,
      action: CONSENT_ACTIONS.REVOKED,
      method,
      actorUserId,
      ipAddress
    });
  }

  logger.info(`Contact supprimé de la liste d'envoi | ${channel}:${normalized} (${reason})`);
  return { suppressed: true, address: normalized, clientsUpdated: clients.length, tenantsUpdated: tenants.length };
};

/**
 * Retire un contact de la liste de suppression (ré-abonnement documenté)
 * et redonne le consentement aux personnes correspondantes.
 */
export const unsuppressContact = async ({ channel, address, method, actorUserId, ipAddress }) => {
  const normalized = normalizeAddress(channel, address);
  if (!normalized) {
    return { unsuppressed: false };
  }

  await SuppressedContact.destroy({ where: { Channel: channel, Address: normalized } });

  const consentField = channel === CHANNELS.SMS ? "SmsConsent" : "EmailConsent";
  const where = contactWhere(channel, normalized);

  const [clients, tenants] = await Promise.all([
    Client.findAll({ where }),
    Tenant.findAll({ where })
  ]);

  for (const person of [...clients, ...tenants]) {
    person[consentField] = true;
    await person.save();
  }

  await logConsent({
    personType: clients.length ? PERSON_TYPES.CLIENT : tenants.length ? PERSON_TYPES.TENANT : PERSON_TYPES.UNKNOWN,
    personId: clients[0]?.Id || tenants[0]?.Id || null,
    channel,
    address: normalized,
    action: CONSENT_ACTIONS.GRANTED,
    method,
    actorUserId,
    ipAddress
  });

  logger.info(`Contact retiré de la liste de suppression | ${channel}:${normalized}`);
  return { unsuppressed: true, address: normalized };
};

/* ------------------------------------------------------------------ */
/* Désinscriptions : verrouillage des contacts (Loi 25 / LCAP)          */
/* ------------------------------------------------------------------ */

const CHANNEL_LABELS = {
  [CHANNELS.SMS]: { contact: "numéro de téléphone", notices: "avis par SMS", howToResubscribe: "en répondant OUI (ou START) par SMS" },
  [CHANNELS.EMAIL]: { contact: "courriel", notices: "avis par courriel", howToResubscribe: null }
};

const REASON_LABELS = {
  [SUPPRESSION_REASONS.STOP_KEYWORD]: "réponse ARRÊT par SMS",
  [SUPPRESSION_REASONS.UNSUBSCRIBE_LINK]: "lien de désabonnement",
  [SUPPRESSION_REASONS.MANUAL]: "retrait manuel",
  [SUPPRESSION_REASONS.COMPLAINT]: "plainte"
};

/**
 * Désinscriptions de plusieurs personnes (Clients ou Tenants) en une requête.
 * Retourne une fonction person → { sms, email } où chaque canal vaut
 * { Reason, ReasonLabel, createdAt } ou null.
 */
export const loadSuppressions = async (persons) => {
  const keys = [];
  for (const person of persons) {
    for (const { channel, addressField } of CONSENT_FIELDS) {
      const address = normalizeAddress(channel, person?.[addressField]);
      if (address) keys.push({ Channel: channel, Address: address });
    }
  }
  const rows = keys.length ? await SuppressedContact.findAll({ where: { [Op.or]: keys } }) : [];
  const byKey = new Map(rows.map((row) => [`${row.Channel}:${row.Address}`, row]));

  return (person) => {
    const result = {};
    for (const { channel, addressField } of CONSENT_FIELDS) {
      const row = byKey.get(`${channel}:${normalizeAddress(channel, person?.[addressField])}`);
      result[channel] = row ? { Reason: row.Reason, ReasonLabel: REASON_LABELS[row.Reason] ?? row.Reason, createdAt: row.createdAt } : null;
    }
    return result;
  };
};

/** Sérialise des personnes en ajoutant `Suppressions` (affichage des désinscriptions). */
export const withSuppressions = async (persons) => {
  const lookup = await loadSuppressions(persons);
  return persons.map((person) => ({ ...(person.toJSON ? person.toJSON() : person), Suppressions: lookup(person) }));
};

/**
 * Une personne désinscrite d'un canal ne peut pas y être réabonnée par un
 * tiers (admin ou propriétaire) : ni cocher de nouveau le consentement, ni
 * remplacer le numéro/courriel (ce qui contournerait la désinscription).
 * Seule la personne peut se réabonner (START par SMS) ; les autres champs
 * et l'autre canal restent modifiables.
 *
 * @param {object} person  Instance actuelle (Client ou Tenant)
 * @param {object} changes Champs reçus
 */
export const assertSuppressionRespected = async (person, changes) => {
  const lookup = await loadSuppressions([person]);
  const suppressions = lookup(person);
  for (const { field, channel, addressField } of CONSENT_FIELDS) {
    if (!suppressions[channel]) continue;
    const labels = CHANNEL_LABELS[channel];
    const how = labels.howToResubscribe ? `, ${labels.howToResubscribe}` : "";
    const reason = ` Cette personne s'est désinscrite des ${labels.notices} (${suppressions[channel].ReasonLabel}) ; seule elle peut se réabonner${how}.`;

    const addressChanged = changes[addressField] !== undefined &&
      normalizeAddress(channel, changes[addressField]) !== normalizeAddress(channel, person[addressField]);
    if (addressChanged) {
      throw new ConflictError(`Le ${labels.contact} ne peut pas être modifié.${reason}`);
    }
    if (changes[field] === true && !person[field]) {
      throw new ConflictError(`Les ${labels.notices} ne peuvent pas être réactivés.${reason}`);
    }
  }
};

/**
 * Nouvelle personne, ou nouveau numéro/courriel : si l'adresse figure déjà dans
 * la liste de désinscription, le consentement de ce canal est forcé à faux.
 * Modifie `data` en place.
 */
export const applySuppressionsToConsents = async (data) => {
  const lookup = await loadSuppressions([data]);
  const suppressions = lookup(data);
  for (const { field, channel } of CONSENT_FIELDS) {
    if (suppressions[channel]) data[field] = false;
  }
  return data;
};
