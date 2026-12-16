import { escapeHtml, questionsSentence, renderEmail, textSignature } from "./emailLayout.js";
import { LOGIN_LINK_TTL_MINUTES } from "../components/portal/portal.constants.js";

/**
 * Courriel « lien de connexion à votre espace client ». Transactionnel :
 * pas de lien de désabonnement (demandé par le client lui-même).
 *
 * @param {{ name?: string|null, reference: string, loginUrl: string }} params
 * @returns {{ subject: string, html: string, text: string }}
 */
export const buildPortalLoginEmail = ({ name, reference, loginUrl }) => {
  const greeting = name ? `Bonjour ${name},` : "Bonjour,";
  const intro = `Voici votre lien pour accéder à votre espace client (contrat ${reference}). Il est valide ${LOGIN_LINK_TTL_MINUTES} minutes et ne sert qu'une fois.`;
  const ignore = "Vous n'avez pas demandé ce lien ? Ignorez simplement ce courriel : personne ne peut accéder à votre contrat sans lui.";

  return {
    subject: "Votre lien de connexion — Groupe CG Déneigement",
    html: renderEmail({
      preheader: `Accédez à votre espace client. Lien valide ${LOGIN_LINK_TTL_MINUTES} minutes.`,
      title: "Connexion à votre espace client",
      greeting,
      paragraphs: [escapeHtml(intro)],
      button: { label: "Accéder à mon contrat", url: loginUrl },
      after: [
        `<span style="font-size: 13px; color: #63666a;">Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br />${escapeHtml(loginUrl)}</span>`,
        `<span style="font-size: 13px; color: #63666a;">${escapeHtml(ignore)} ${escapeHtml(questionsSentence())}</span>`
      ]
    }),
    text: [greeting, "", intro, "", `Accéder à mon contrat : ${loginUrl}`, "", ignore, questionsSentence(), "", ...textSignature()].join("\n")
  };
};
