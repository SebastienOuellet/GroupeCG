import crypto from "node:crypto";
import { ConfigService } from "../config/configService.js";
import { escapeHtml, renderEmail } from "./emailLayout.js";

const configService = new ConfigService();

const SMS_MAX_BODY_LENGTH = 450;
const SMS_UNSUBSCRIBE_FOOTER = "\nRépondez ARRET pour vous désabonner.";

/**
 * Interpole {{prenom}}, {{adresse}}, {{reference}} dans un gabarit.
 */
export const interpolate = (template, { firstName, address, reference } = {}) => {
  return String(template || "")
    .replaceAll("{{prenom}}", firstName || "")
    .replaceAll("{{adresse}}", address || "")
    .replaceAll("{{reference}}", reference || "")
    .trim();
};

/**
 * Corps SMS final: tronqué + pied de désabonnement obligatoire (LCAP).
 */
export const buildSmsBody = (body, variables) => {
  const interpolated = interpolate(body, variables);
  const truncated =
    interpolated.length > SMS_MAX_BODY_LENGTH
      ? `${interpolated.slice(0, SMS_MAX_BODY_LENGTH - 1)}…`
      : interpolated;
  return `${truncated}${SMS_UNSUBSCRIBE_FOOTER}`;
};

/**
 * Jeton HMAC de désabonnement courriel — stateless, aucune table nécessaire.
 */
export const buildUnsubscribeToken = (email) => {
  const secret = configService.get("UNSUBSCRIBE_SECRET");
  if (!secret) {
    throw new Error("UNSUBSCRIBE_SECRET n'est pas configuré.");
  }
  return crypto.createHmac("sha256", secret).update(String(email).trim().toLowerCase()).digest("hex");
};

export const verifyUnsubscribeToken = (email, token) => {
  const expected = buildUnsubscribeToken(email);
  const a = Buffer.from(expected);
  const b = Buffer.from(String(token || ""));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

export const buildUnsubscribeUrl = (email) => {
  const base = configService.get("PUBLIC_BASE_URL");
  const token = buildUnsubscribeToken(email);
  return `${base}/desabonnement?e=${encodeURIComponent(email)}&t=${token}`;
};

/**
 * Enveloppe HTML FR avec pied de désabonnement obligatoire (LCAP).
 */
export const buildEmailHtml = (body, recipientEmail, variables) => {
  // Corps rédigé par l'admin (gabarit) : inséré tel quel, comme avant.
  const paragraphs = interpolate(body, variables)
    .split(/\n{2,}/)
    .map((block) => block.replaceAll("\n", "<br />"));
  const unsubscribeUrl = buildUnsubscribeUrl(recipientEmail);
  return renderEmail({
    preheader: interpolate(body, variables).replace(/<[^>]+>/g, "").slice(0, 120),
    paragraphs,
    footerNote: `Vous recevez ce courriel parce que vous êtes associé à un contrat de déneigement.<br /><a href="${escapeHtml(unsubscribeUrl)}" style="color: #001a70;">Se désabonner</a>`
  });
};

export const buildEmailText = (body, recipientEmail, variables) => {
  const interpolated = interpolate(body, variables);
  return `${interpolated}\n\n---\nSe désabonner: ${buildUnsubscribeUrl(recipientEmail)}`;
};
