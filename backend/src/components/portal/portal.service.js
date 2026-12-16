import crypto from "node:crypto";
import { Op } from "sequelize";
import db from "../../../models/index.js";
import { ConfigService } from "../../config/configService.js";
import { logger } from "../../config/logger.js";
import { getTransactionalEmailProvider } from "../../notifications/providerFactory.js";
import { buildPortalLoginEmail } from "../../notifications/PortalEmailBuilder.js";
import {
  INVALID_LOGIN_LINK_MESSAGE,
  LOGIN_LINK_MAX_PER_WINDOW,
  LOGIN_LINK_RETENTION_DAYS,
  LOGIN_LINK_SENT_MESSAGE,
  LOGIN_LINK_TOKEN_BYTES,
  LOGIN_LINK_TTL_MINUTES,
  LOGIN_LINK_WINDOW_MINUTES
} from "./portal.constants.js";
import { BadRequestError, ForbiddenError, UnauthorizedError } from "../../errors/Errors.js";
import { signPortalToken } from "./portal.token.js";
import * as tenantService from "../tenant/tenant.service.js";
import * as consentService from "../consent/consent.service.js";
import { CONSENT_METHODS, PERSON_TYPES } from "../consent/consent.constants.js";
import { CHANNELS } from "../notification/notification.constants.js";

const { Contract, Client, ServiceAddress, Tenant, PortalLoginLink } = db;

const configService = new ConfigService();

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");
const normalizeEmail = (email) => String(email ?? "").trim().toLowerCase();
const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60 * 1000);

const buildLoginUrl = (token) =>
  // Jeton dans le fragment (#) : jamais envoyé au serveur web ni dans le Referer.
  `${configService.get("PUBLIC_BASE_URL").replace(/\/$/, "")}/portail/connexion#jeton=${token}`;

const clientDisplayName = (client) => client.FirstName || client.CompanyName || null;

/**
 * Étape 1 de la connexion : numéro de référence (YY-XXXX) + courriel du client
 * au contrat. Si les deux correspondent, un lien à usage unique part par
 * courriel (notre gabarit). La réponse est toujours la même, que le contrat
 * existe ou non, et l'envoi n'est pas attendu (pas d'écart de temps révélateur).
 */
export const requestLoginLink = async ({ reference, email }, ipAddress) => {
  const normalizedEmail = normalizeEmail(email);
  if (!reference || !String(reference).trim() || !normalizedEmail) {
    throw new BadRequestError("Le numéro de référence et le courriel sont requis.");
  }

  const contract = await Contract.findOne({
    where: { Reference: String(reference).trim().toUpperCase() },
    include: [{ model: Client, as: "Client" }]
  });

  if (contract && normalizeEmail(contract.Client?.Email) === normalizedEmail) {
    const recentCount = await PortalLoginLink.count({
      where: { ContractId: contract.Id, createdAt: { [Op.gte]: minutesAgo(LOGIN_LINK_WINDOW_MINUTES) } }
    });

    if (recentCount < LOGIN_LINK_MAX_PER_WINDOW) {
      const token = crypto.randomBytes(LOGIN_LINK_TOKEN_BYTES).toString("base64url");
      await PortalLoginLink.create({
        ContractId: contract.Id,
        TokenHash: hashToken(token),
        Email: normalizedEmail,
        ExpiresAt: new Date(Date.now() + LOGIN_LINK_TTL_MINUTES * 60 * 1000),
        RequestIp: ipAddress ?? null
      });

      const message = buildPortalLoginEmail({
        name: clientDisplayName(contract.Client),
        reference: contract.Reference,
        loginUrl: buildLoginUrl(token)
      });
      getTransactionalEmailProvider()
        .send({ to: contract.Client.Email, ...message })
        .then(() => logger.info(`Lien de connexion au portail envoyé | contrat: ${contract.Reference}`))
        .catch((error) => logger.error(`Échec d'envoi du lien de connexion au portail | contrat: ${contract.Reference} - ${error.message}`));
    } else {
      logger.warn(`Trop de liens de connexion demandés | contrat: ${contract.Reference} - ip: ${ipAddress}`);
    }
  }

  PortalLoginLink.destroy({ where: { createdAt: { [Op.lt]: new Date(Date.now() - LOGIN_LINK_RETENTION_DAYS * 86400000) } } }).catch(
    (error) => logger.error(`Purge des liens de connexion au portail : ${error.message}`)
  );

  return { message: LOGIN_LINK_SENT_MESSAGE };
};

/**
 * Étape 2 : le client ouvre le lien. Le jeton est consommé de façon atomique
 * (UPDATE … WHERE UsedAt IS NULL) : deux clics simultanés n'ouvrent pas deux sessions.
 */
export const verifyLoginLink = async ({ token }, ipAddress) => {
  if (!token || typeof token !== "string") {
    throw new UnauthorizedError(INVALID_LOGIN_LINK_MESSAGE);
  }

  const now = new Date();
  const [count, rows] = await PortalLoginLink.update(
    { UsedAt: now, UsedIp: ipAddress ?? null },
    {
      where: { TokenHash: hashToken(token), UsedAt: null, ExpiresAt: { [Op.gt]: now } },
      returning: true
    }
  );

  if (count !== 1) {
    throw new UnauthorizedError(INVALID_LOGIN_LINK_MESSAGE);
  }

  return { token: signPortalToken(rows[0].ContractId) };
};

/** Charge le contrat scopé à la session (le seul que le token autorise). */
const getOwnContract = async (contractId) => {
  const contract = await Contract.findByPk(contractId, {
    include: [
      { model: Client, as: "Client" },
      { model: ServiceAddress, as: "ServiceAddress", include: [{ model: Tenant, as: "Tenants" }] }
    ]
  });
  if (!contract) {
    throw new UnauthorizedError("Session expirée. Veuillez vous reconnecter.");
  }
  return contract;
};

export const getMe = async (contractId) => {
  const contract = await getOwnContract(contractId);
  const client = contract.Client;
  const address = contract.ServiceAddress;
  const activeTenants = (address.Tenants || []).filter((t) => t.IsActive);
  const suppressionsOf = await consentService.loadSuppressions([client, ...activeTenants]);

  return {
    contract: {
      Reference: contract.Reference,
      ContractNumber: contract.ContractNumber,
      SeasonStartYear: contract.SeasonStartYear,
      Status: contract.Status,
      StartDate: contract.StartDate,
      EndDate: contract.EndDate
    },
    client: {
      FirstName: client.FirstName,
      LastName: client.LastName,
      CompanyName: client.CompanyName,
      Email: client.Email,
      Phone: client.Phone,
      SmsConsent: client.SmsConsent,
      EmailConsent: client.EmailConsent,
      Suppressions: suppressionsOf(client)
    },
    serviceAddress: {
      CivicNumber: address.CivicNumber,
      Street: address.Street,
      City: address.City,
      PostalCode: address.PostalCode
    },
    tenants: activeTenants.map((tenant) => ({ ...tenant.toJSON(), Suppressions: suppressionsOf(tenant) }))
  };
};

export const createTenant = async (contractId, tenantInfo, ipAddress) => {
  const contract = await getOwnContract(contractId);
  return tenantService.createTenant(
    { ...tenantInfo, ServiceAddressId: contract.ServiceAddressId },
    { method: CONSENT_METHODS.SELF_SERVICE, ipAddress }
  );
};

/** Vérifie que le locataire vit bien à l'adresse du contrat de la session. */
const assertOwnsTenant = async (contractId, tenantId) => {
  const contract = await getOwnContract(contractId);
  const tenant = await tenantService.getTenantById(tenantId);
  if (tenant.ServiceAddressId !== contract.ServiceAddressId) {
    throw new ForbiddenError("Ce locataire n'appartient pas à votre contrat.");
  }
  return tenant;
};

export const updateTenant = async (contractId, tenantId, tenantInfo, ipAddress) => {
  await assertOwnsTenant(contractId, tenantId);
  return tenantService.updateTenant(tenantId, tenantInfo, { method: CONSENT_METHODS.SELF_SERVICE, ipAddress });
};

export const deactivateTenant = async (contractId, tenantId) => {
  await assertOwnsTenant(contractId, tenantId);
  return tenantService.deactivateTenant(tenantId);
};

/**
 * Préférences du client lui-même. Il peut se réabonner aux courriels s'il
 * s'était désinscrit (c'est bien la personne concernée : réabonnement
 * volontaire, journalisé avec son IP). Pour les SMS, non : Twilio bloque
 * tant que la personne n'a pas répondu OUI/START depuis son téléphone.
 */
export const updatePreferences = async (contractId, { SmsConsent, EmailConsent }, ipAddress) => {
  const contract = await getOwnContract(contractId);
  let client = contract.Client;

  const suppressions = (await consentService.loadSuppressions([client]))(client);
  if (EmailConsent === true && suppressions[CHANNELS.EMAIL]) {
    await consentService.unsuppressContact({
      channel: CHANNELS.EMAIL,
      address: client.Email,
      method: CONSENT_METHODS.SELF_SERVICE,
      ipAddress
    });
    client = await client.reload();
  }

  const previous = { SmsConsent: client.SmsConsent, EmailConsent: client.EmailConsent };
  await consentService.assertSuppressionRespected(client, {
    ...(SmsConsent !== undefined && { SmsConsent: !!SmsConsent }),
    ...(EmailConsent !== undefined && { EmailConsent: !!EmailConsent })
  });

  if (SmsConsent !== undefined) client.SmsConsent = !!SmsConsent;
  if (EmailConsent !== undefined) client.EmailConsent = !!EmailConsent;
  await client.save();

  await consentService.logPersonConsentChanges(PERSON_TYPES.CLIENT, client, previous, {
    method: CONSENT_METHODS.SELF_SERVICE,
    ipAddress
  });

  return { SmsConsent: client.SmsConsent, EmailConsent: client.EmailConsent };
};
