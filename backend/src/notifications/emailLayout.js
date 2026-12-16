import { ConfigService } from "../config/configService.js";
import { BRAND_COLORS } from "../documents/brand.js";

const configService = new ConfigService();

/** Identifiant du logo joint en ligne (voir NodemailerEmailProvider). */
export const EMAIL_LOGO_CID = "logo-groupecg";

const FONT_STACK = "'Poppins', 'Segoe UI', Helvetica, Arial, sans-serif";
const { primary: NAVY, steel: STEEL, text: TEXT, muted: MUTED, tint: TINT } = BRAND_COLORS;

/** Échappe une valeur saisie (nom, adresse, référence) avant insertion dans le HTML. */
export const escapeHtml = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

/** Coordonnées de l'entreprise pour la signature (texte brut). */
export const companyContact = () => ({
  name: configService.get("COMPANY_NAME"),
  address: configService.get("COMPANY_ADDRESS"),
  phone: configService.get("COMPANY_PHONE"),
  email: configService.get("COMPANY_EMAIL")
});

/** « Pour toute question, … » : propose de répondre seulement si les réponses arrivent quelque part. */
export const questionsSentence = () =>
  configService.get("EMAIL_REPLY_TO")
    ? "Pour toute question, répondez simplement à ce courriel ou appelez-nous."
    : "Pour toute question, n'hésitez pas à communiquer avec nous.";

/** Signature texte brut, pour la partie text/plain des courriels. */
export const textSignature = () => {
  const { name, phone, email } = companyContact();
  return [name, [phone, email].filter(Boolean).join(" · ")].filter(Boolean);
};

const summaryHtml = ({ rows = [], highlight } = {}) => {
  if (!rows.length && !highlight) return "";
  const rowHtml = rows
    .map(
      (row) => `<tr>
                    <td style="padding: 6px 0; font-size: 14px; color: ${MUTED};">${escapeHtml(row.label)}</td>
                    <td align="right" style="padding: 6px 0; font-size: 14px; color: ${TEXT}; font-weight: 600;">${escapeHtml(row.value)}</td>
                  </tr>`
    )
    .join("\n");
  const highlightHtml = highlight
    ? `<tr>
                    <td colspan="2" style="padding: ${rows.length ? "12px" : "0"} 0 0;">
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse: collapse;">
                        <tr>
                          <td style="background: ${NAVY}; border-radius: 6px 0 0 6px; padding: 14px 16px; font-size: 15px; color: #ffffff; font-weight: 600;">${escapeHtml(highlight.label)}</td>
                          <td align="right" style="background: ${NAVY}; border-radius: 0 6px 6px 0; padding: 14px 16px; font-size: 20px; color: #ffffff; font-weight: 700; white-space: nowrap;">${escapeHtml(highlight.value)}</td>
                        </tr>
                      </table>
                      ${highlight.note ? `<p style="margin: 6px 0 0; font-size: 12px; color: ${MUTED}; text-align: right;">${escapeHtml(highlight.note)}</p>` : ""}
                    </td>
                  </tr>`
    : "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 24px 0; background: ${TINT}; border-radius: 8px; border-collapse: separate;">
              <tr><td style="padding: 16px 20px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse: collapse; font-family: ${FONT_STACK};">
                  ${rowHtml}
                  ${highlightHtml}
                </table>
              </td></tr>
            </table>`;
};

const buttonHtml = (button) =>
  button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin: 28px 0;">
              <tr><td style="background: ${NAVY}; border-radius: 6px;">
                <a href="${escapeHtml(button.url)}" style="display: inline-block; padding: 14px 28px; font-family: ${FONT_STACK}; font-size: 15px; font-weight: 600; color: #ffffff; text-decoration: none;">${escapeHtml(button.label)}</a>
              </td></tr>
            </table>`
    : "";

/**
 * Gabarit commun des courriels Groupe CG Déneigement : bandeau bleu nuit avec
 * le logo renversé, filet gris acier, carte blanche, pied avec les coordonnées.
 * Tableaux et styles en ligne : seule mise en page fiable dans Gmail et Outlook.
 *
 * @param {object} params
 * @param {string} [params.preheader]  Aperçu affiché dans la liste des courriels
 * @param {string} [params.title]      Titre de la carte (texte brut)
 * @param {string} [params.greeting]   « Bonjour Marie, » (texte brut)
 * @param {string[]} [params.paragraphs] Paragraphes en HTML (valeurs déjà échappées)
 * @param {{ rows?: {label: string, value: string}[], highlight?: {label: string, value: string, note?: string} }} [params.summary]
 * @param {{ label: string, url: string }} [params.button]
 * @param {string[]} [params.after]    Paragraphes HTML après le résumé et le bouton
 * @param {string} [params.footerNote] HTML ajouté au pied (ex. lien de désabonnement)
 * @returns {string}
 */
export const renderEmail = ({ preheader = "", title, greeting, paragraphs = [], summary, button, after = [], footerNote = "" }) => {
  const { address, phone, email } = companyContact();
  const name = configService.get("EMAIL_FROM_NAME");
  const paragraph = (html) => `<p style="margin: 0 0 14px; font-size: 15px; line-height: 1.6; color: ${TEXT};">${html}</p>`;
  const contactLinks = [
    phone && `<a href="tel:${escapeHtml(phone.replace(/[^\d+]/g, ""))}" style="color: ${NAVY}; text-decoration: none; font-weight: 600;">${escapeHtml(phone)}</a>`,
    email && `<a href="mailto:${escapeHtml(email)}" style="color: ${NAVY}; text-decoration: none; font-weight: 600;">${escapeHtml(email)}</a>`
  ].filter(Boolean);

  return `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light" />
  <link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;600;700&display=swap" rel="stylesheet" />
  <title>${escapeHtml(title || name)}</title>
</head>
<body style="margin: 0; padding: 0; background: #f2f3f6; font-family: ${FONT_STACK}; color: ${TEXT};">
  <div style="display: none; max-height: 0; overflow: hidden; opacity: 0;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background: #f2f3f6;">
    <tr>
      <td align="center" style="padding: 24px 12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width: 600px; border-collapse: collapse;">
          <tr>
            <td style="background: ${NAVY}; padding: 26px 32px; border-radius: 10px 10px 0 0;">
              <img src="cid:${EMAIL_LOGO_CID}" width="190" alt="${escapeHtml(name)}" style="display: block; width: 190px; max-width: 100%; height: auto; border: 0; color: #ffffff; font-size: 20px; font-weight: 700;" />
            </td>
          </tr>
          <tr><td style="background: ${STEEL}; height: 4px; line-height: 4px; font-size: 0;">&nbsp;</td></tr>
          <tr>
            <td style="background: #ffffff; padding: 32px; font-family: ${FONT_STACK};">
              ${title ? `<h1 style="margin: 0 0 18px; font-size: 21px; line-height: 1.3; font-weight: 700; color: ${NAVY};">${escapeHtml(title)}</h1>` : ""}
              ${greeting ? paragraph(escapeHtml(greeting)) : ""}
              ${paragraphs.map(paragraph).join("\n              ")}
              ${summaryHtml(summary)}
              ${buttonHtml(button)}
              ${after.map(paragraph).join("\n              ")}
            </td>
          </tr>
          <tr>
            <td style="background: #ffffff; padding: 0 32px 28px; border-radius: 0 0 10px 10px; font-family: ${FONT_STACK};">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top: 1px solid #e3e5e8;">
                <tr><td style="padding-top: 18px; font-size: 13px; line-height: 1.6; color: ${MUTED};">
                  <strong style="color: ${NAVY}; font-size: 14px;">${escapeHtml(name)}</strong><br />
                  ${address ? `${escapeHtml(address)}<br />` : ""}
                  ${contactLinks.join(" &nbsp;·&nbsp; ")}
                </td></tr>
              </table>
            </td>
          </tr>
          ${footerNote ? `<tr><td style="padding: 16px 32px 0; font-family: ${FONT_STACK}; font-size: 12px; line-height: 1.5; color: ${MUTED}; text-align: center;">${footerNote}</td></tr>` : ""}
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};
