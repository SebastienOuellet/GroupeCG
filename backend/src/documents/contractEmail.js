import { formatDate, formatMoney } from "./contractPdf.js";
import { escapeHtml, questionsSentence, renderEmail, textSignature } from "../notifications/emailLayout.js";

/**
 * Courriel qui accompagne le contrat PDF. Message transactionnel (contrat en
 * cours avec le client) : pas de lien de désabonnement au sens de la LCAP.
 */
export const buildContractEmail = ({ contract, invoice, installments = [], dueDate }) => {
  // 2 versements et plus : une ligne par versement (montant et date)
  const schedule = installments.length > 1
    ? installments.map((row) => ({
      label: `Versement du ${formatDate(row.DueDate)}`,
      value: `${formatMoney(row.Amount)}${row.PaidAt ? ` (reçu le ${formatDate(row.PaidAt)})` : ""}`
    }))
    : [{ label: "Payable au plus tard le", value: formatDate(installments[0]?.DueDate ?? dueDate) }];
  const firstName = contract.Client?.FirstName || "";
  const season = `${contract.SeasonStartYear}-${contract.SeasonStartYear + 1}`;
  const amount = formatMoney(invoice.Amount);

  const subject = `Votre contrat de déneigement ${season} — ${contract.Reference}`;
  const greeting = `Bonjour ${firstName},`.replace(" ,", ",");

  const text = [
    greeting,
    "",
    `Merci de nous confier votre déneigement cette saison ! Vous trouverez ci-joint votre contrat ${season} (référence ${contract.Reference}).`,
    "",
    `Référence : ${contract.Reference}`,
    ...schedule.map((row) => `${row.label} : ${row.value}`),
    `Montant à payer : ${amount} (taxes incluses)`,
    "",
    questionsSentence(),
    "",
    "Merci de votre confiance,",
    ...textSignature()
  ].join("\n");

  const html = renderEmail({
    preheader: `Votre contrat ${season} : ${amount} (taxes incluses).`,
    title: `Votre contrat de déneigement ${season}`,
    greeting,
    paragraphs: [
      `Merci de nous confier votre déneigement cette saison ! Vous trouverez <strong>ci-joint votre contrat en PDF</strong> (référence <strong>${escapeHtml(contract.Reference)}</strong>).`
    ],
    summary: {
      rows: [{ label: "Référence", value: contract.Reference }, ...schedule],
      highlight: { label: "Montant à payer", value: amount, note: "Taxes incluses" }
    },
    after: [
      questionsSentence(),
      "Merci de votre confiance et bon hiver !"
    ]
  });

  return { subject, text, html };
};
