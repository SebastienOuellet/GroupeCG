import { ConfigService } from "../config/configService.js";
import { USER_ROLES } from "../components/user/user.constants.js";
import { escapeHtml, renderEmail } from "./emailLayout.js";

const configService = new ConfigService();

const ROLE_LABELS = {
  [USER_ROLES.ADMIN]: "administrateur",
  [USER_ROLES.OPERATOR]: "opérateur",
  [USER_ROLES.USER]: "utilisateur"
};

const getLoginUrl = () => `${configService.get("PUBLIC_BASE_URL").replace(/\/$/, "")}/login`;

/**
 * Gabarit commun. Courriel transactionnel (compte employé) : pas de lien de
 * désabonnement, ce n'est pas un message commercial au sens de la LCAP.
 */
const wrapHtml = ({ title, greeting, intro, email, password, loginUrl }) =>
  renderEmail({
    preheader: "Vos informations de connexion à l'application Groupe CG.",
    title,
    greeting,
    paragraphs: [intro],
    summary: {
      rows: [
        { label: "Courriel", value: email },
        ...(password ? [{ label: "Mot de passe", value: password }] : [])
      ]
    },
    button: { label: "Ouvrir l'application", url: loginUrl },
    after: [
      `<span style="font-size: 13px; color: #63666a;">Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br />${escapeHtml(loginUrl)}</span>`,
      "<span style=\"font-size: 13px; color: #63666a;\">Conservez ce courriel en lieu sûr et ne le transférez à personne.</span>"
    ]
  });

const buildText = ({ greetingText, introText, email, password, loginUrl }) =>
  [
    greetingText,
    "",
    introText,
    "",
    `Courriel : ${email}`,
    ...(password ? [`Mot de passe : ${password}`] : []),
    "",
    `Ouvrir l'application : ${loginUrl}`,
    "",
    "Conservez ce courriel en lieu sûr et ne le transférez à personne."
  ].join("\n");

/**
 * @param {{ email: string, name?: string|null, role: string, password?: string|null }} params
 * @returns {{ subject: string, html: string, text: string }}
 */
export const buildWelcomeEmail = ({ email, name, role, password }) => {
  const loginUrl = getLoginUrl();
  const roleLabel = ROLE_LABELS[role] ?? "utilisateur";
  const greetingText = name ? `Bonjour ${name},` : "Bonjour,";
  const introText = `Un compte ${roleLabel} a été créé pour vous sur l'application Groupe CG. Voici vos informations de connexion :`;
  return {
    subject: "Votre accès à l'application Groupe CG",
    html: wrapHtml({
      title: "Bienvenue dans l'équipe !",
      greeting: greetingText,
      intro: `Un compte <strong>${roleLabel}</strong> a été créé pour vous sur l'application Groupe CG. Voici vos informations de connexion :`,
      email,
      password,
      loginUrl
    }),
    text: buildText({ greetingText, introText, email, password, loginUrl })
  };
};

/**
 * @param {{ email: string, name?: string|null, password?: string|null }} params
 * @returns {{ subject: string, html: string, text: string }}
 */
export const buildPasswordChangedEmail = ({ email, name, password }) => {
  const loginUrl = getLoginUrl();
  const greetingText = name ? `Bonjour ${name},` : "Bonjour,";
  const introText = "Le mot de passe de votre compte Groupe CG a été modifié par un administrateur.";
  return {
    subject: "Votre mot de passe Déneigement Groupe CG a été modifié",
    html: wrapHtml({
      title: "Mot de passe modifié",
      greeting: greetingText,
      intro: introText,
      email,
      password,
      loginUrl
    }),
    text: buildText({ greetingText, introText, email, password, loginUrl })
  };
};
