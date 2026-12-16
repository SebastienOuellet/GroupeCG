import { formatDate, formatMoney } from "./contractPdf.js";
import { escapeHtml, questionsSentence, renderEmail, textSignature } from "../notifications/emailLayout.js";

/**
 * Rappel de paiement d'un contrat en souffrance. Message transactionnel
 * (contrat en cours avec le client) : pas de lien de désabonnement LCAP.
 * Ton courtois : un oubli est le cas le plus fréquent.
 */
export const buildPaymentReminderEmail = ({ contract, invoice, amountDue, dueDate, balance }) => {
  const firstName = contract.Client?.FirstName || "";
  const season = `${contract.SeasonStartYear}-${contract.SeasonStartYear + 1}`;
  const greeting = `Bonjour ${firstName},`.replace(" ,", ",");

  const subject = `Rappel de paiement — contrat de déneigement ${contract.Reference}`;
  const rows = [
    { label: "Référence", value: contract.Reference },
    { label: "N° de paiement", value: invoice.InvoiceNumber },
    { label: "Échéance", value: formatDate(dueDate) },
    ...(Number(balance) > Number(amountDue) ? [{ label: "Solde total du contrat", value: formatMoney(balance) }] : [])
  ];
  const intro = `Sauf erreur de notre part, nous n'avons pas encore reçu le paiement de votre contrat de déneigement ${season}`;

  const text = [
    greeting,
    "",
    `${intro} (référence ${contract.Reference}).`,
    "",
    ...rows.map((row) => `${row.label} : ${row.value}`),
    `Montant échu : ${formatMoney(amountDue)}`,
    "",
    `Si votre paiement a été fait récemment, merci de ne pas tenir compte de ce message. ${questionsSentence()}`,
    "",
    "Merci de votre confiance,",
    ...textSignature()
  ].join("\n");

  const html = renderEmail({
    preheader: `Montant échu : ${formatMoney(amountDue)} — contrat ${contract.Reference}.`,
    title: "Petit rappel de paiement",
    greeting,
    paragraphs: [`${intro} (référence <strong>${escapeHtml(contract.Reference)}</strong>).`],
    summary: { rows, highlight: { label: "Montant échu", value: formatMoney(amountDue) } },
    after: [
      `Si votre paiement a été fait récemment, merci de ne pas tenir compte de ce message. ${questionsSentence()}`,
      "Merci de votre confiance !"
    ]
  });

  return { subject, text, html };
};
