import { ConfigService } from "../config/configService.js";
import { formatDate, formatMoney } from "./contractPdf.js";

const configService = new ConfigService();

const escapeHtml = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

/**
 * Rappel de paiement d'un contrat en souffrance. Message transactionnel
 * (contrat en cours avec le client) : pas de lien de désabonnement LCAP.
 * Ton courtois : un oubli est le cas le plus fréquent.
 */
export const buildPaymentReminderEmail = ({ contract, invoice, amountDue, dueDate, balance }) => {
  const company = configService.get("COMPANY_NAME");
  const firstName = contract.Client?.FirstName || "";
  const season = `${contract.SeasonStartYear}-${contract.SeasonStartYear + 1}`;
  const contact = [configService.get("COMPANY_PHONE"), configService.get("COMPANY_EMAIL")].filter(Boolean).join(" · ");

  const subject = `Rappel de paiement — contrat de déneigement ${contract.Reference}`;
  const rows = [
    { label: "Montant échu", value: formatMoney(amountDue) },
    { label: "Échéance", value: formatDate(dueDate) },
    ...(Number(balance) > Number(amountDue) ? [{ label: "Solde total du contrat", value: formatMoney(balance) }] : []),
    { label: "N° de paiement", value: invoice.InvoiceNumber }
  ];

  const text = [
    `Bonjour ${firstName},`.trim(),
    "",
    `Sauf erreur de notre part, nous n'avons pas encore reçu le paiement de votre contrat de déneigement ${season} (référence ${contract.Reference}).`,
    "",
    ...rows.map((row) => `${row.label} : ${row.value}`),
    "",
    "Si votre paiement a été fait récemment, merci de ne pas tenir compte de ce message. Pour toute question, contactez-nous.",
    "",
    "Merci de votre confiance.",
    company,
    ...(contact ? [contact] : [])
  ].join("\n");

  const html = `<!doctype html>
<html lang="fr">
<body style="font-family: Arial, sans-serif; color: #2f3840; max-width: 600px; margin: 0 auto; padding: 16px;">
  <div style="border-top: 4px solid #052261; padding-top: 16px;">
    <p>Bonjour ${escapeHtml(firstName)},</p>
    <p>Sauf erreur de notre part, nous n'avons pas encore reçu le paiement de votre contrat de déneigement ${season} (référence <strong>${escapeHtml(contract.Reference)}</strong>).</p>
    <table style="margin: 16px 0; font-size: 15px;">
${rows.map((row) => `      <tr><td style="padding: 4px 16px 4px 0; color: #7a8591;">${escapeHtml(row.label)}</td><td><strong>${escapeHtml(row.value)}</strong></td></tr>`).join("\n")}
    </table>
    <p>Si votre paiement a été fait récemment, merci de ne pas tenir compte de ce message. Pour toute question, contactez-nous.</p>
    <p>Merci de votre confiance.</p>
    <p style="color: #7a8591; font-size: 13px;">${escapeHtml(company)}${contact ? `<br />${escapeHtml(contact)}` : ""}</p>
  </div>
</body>
</html>`;

  return { subject, text, html };
};
