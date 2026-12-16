/** Durée de validité d'un lien de connexion au portail envoyé par courriel. */
export const LOGIN_LINK_TTL_MINUTES = 15;

/** Au plus N liens par contrat dans la fenêtre ci-dessous (au-delà : rien n'est envoyé, réponse identique). */
export const LOGIN_LINK_MAX_PER_WINDOW = 3;
export const LOGIN_LINK_WINDOW_MINUTES = 15;

/** Les liens expirés sont purgés après ce délai (on garde une trace courte des demandes). */
export const LOGIN_LINK_RETENTION_DAYS = 30;

/** Octets aléatoires du jeton (encodé base64url dans le lien). */
export const LOGIN_LINK_TOKEN_BYTES = 32;

/** Message unique, que le contrat existe ou non : ne révèle rien. */
export const LOGIN_LINK_SENT_MESSAGE =
  "Si ce numéro de référence et ce courriel correspondent à un contrat, un lien de connexion vient d'y être envoyé. Il est valide 15 minutes.";

export const INVALID_LOGIN_LINK_MESSAGE = "Ce lien de connexion est invalide, expiré ou déjà utilisé. Demandez-en un nouveau.";
