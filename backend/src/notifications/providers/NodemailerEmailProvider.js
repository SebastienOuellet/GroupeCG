import fs from "node:fs";
import nodemailer from "nodemailer";
import { EmailProvider } from "./EmailProvider.js";
import { ConfigService } from "../../config/configService.js";
import { InternalServerError } from "../../errors/Errors.js";
import { logger } from "../../config/logger.js";
import { BRAND_ASSETS } from "../../documents/brand.js";
import { EMAIL_LOGO_CID } from "../emailLayout.js";

const configService = new ConfigService();

export class NodemailerEmailProvider extends EmailProvider {
  constructor() {
    super();
    const server = configService.get("SMTPGO_SERVER");
    const user = configService.get("SMTPGO_USER");
    const pw = configService.get("SMTPGO_PW");

    if (!server || !user || !pw) {
      throw new InternalServerError(
        "Configuration SMTP incomplète: SMTPGO_SERVER, SMTPGO_USER et SMTPGO_PW sont requis."
      );
    }

    // « Groupe CG Déneigement <no-reply@…> » plutôt que l'adresse seule dans la boîte du client.
    this.from = { name: configService.get("EMAIL_FROM_NAME"), address: configService.get("NO_REPLY_EMAIL") };
    // L'expéditeur est un no-reply : les réponses des clients vont à l'adresse de l'entreprise.
    this.replyTo = configService.get("EMAIL_REPLY_TO") || undefined;
    this.transporter = nodemailer.createTransport({
      host: server,
      port: configService.get("SMTPGO_PORT"),
      auth: { user, pass: pw }
    });
  }

  /** Logo joint « en ligne » (cid) : affiché sans que le client ait à autoriser les images externes. */
  logoAttachment(html) {
    if (!html?.includes(`cid:${EMAIL_LOGO_CID}`)) return [];
    if (!fs.existsSync(BRAND_ASSETS.logoEmail)) {
      logger.warn(`Logo du courriel introuvable (${BRAND_ASSETS.logoEmail}) : envoyé sans logo.`);
      return [];
    }
    return [{ filename: "groupe-cg.png", path: BRAND_ASSETS.logoEmail, cid: EMAIL_LOGO_CID, contentDisposition: "inline" }];
  }

  async send({ to, subject, html, text, attachments }) {
    const info = await this.transporter.sendMail({
      from: this.from,
      replyTo: this.replyTo,
      to,
      subject,
      html,
      text,
      attachments: [...this.logoAttachment(html), ...(attachments ?? [])]
    });
    return { providerMessageId: info.messageId };
  }
}
