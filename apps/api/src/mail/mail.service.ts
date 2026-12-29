import { Injectable, Logger } from "@nestjs/common";
import nodemailer, { type Transporter } from "nodemailer";

/**
 * Sends email over SMTP (SMTP_URL, e.g. smtp://user:pass@host:587). Docker Compose points it at
 * Mailpit, which catches every message for viewing at http://localhost:8025.
 * Without SMTP_URL, messages are written to the log instead (local development only).
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transport: Transporter | null = process.env.SMTP_URL ? nodemailer.createTransport(process.env.SMTP_URL) : null;
  private readonly from = process.env.MAIL_FROM ?? "Casper Reverie Magician <no-reply@localhost>";

  async send(msg: { to: string; subject: string; text: string; html: string }): Promise<void> {
    if (!this.transport) {
      this.logger.warn(`SMTP_URL not set; email to ${msg.to} not sent:\n${msg.subject}\n${msg.text}`);
      return;
    }
    await this.transport.sendMail({ from: this.from, ...msg });
  }
}

/** Escape text for safe use inside the HTML email body. */
export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
