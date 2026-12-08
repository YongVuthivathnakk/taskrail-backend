import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';

/**
 * Sends emails over SMTP (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_SECURE, MAIL_FROM).
 * Locally SMTP_HOST is the Mailpit container (inbox at http://localhost:8025); on the server, a real SMTP account.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transport: Transporter | null;
  private readonly from: string;

  constructor(config: ConfigService) {
    const host = config.get<string>('SMTP_HOST');
    const user = config.get<string>('SMTP_USER');
    this.from = config.get<string>('MAIL_FROM', 'TaskRail <no-reply@taskrail.local>');
    this.transport = host
      ? nodemailer.createTransport({
          host,
          port: Number(config.get<string>('SMTP_PORT', '587')),
          secure: config.get<string>('SMTP_SECURE') === 'true', // true for port 465
          auth: user ? { user, pass: config.get<string>('SMTP_PASS', '') } : undefined,
        })
      : null;
  }

  /**
   * Best effort: returns false if the email could not be sent (the user can press "Resend").
   * Never logs the code or the address.
   */
  async sendVerificationCode(to: string, name: string, code: string): Promise<boolean> {
    if (!this.transport) {
      this.logger.warn('SMTP_HOST is not set: verification email not sent');
      return false;
    }
    try {
      await this.transport.sendMail({
        from: this.from,
        to,
        subject: `${code} is your TaskRail verification code`,
        text: `Hi ${name},\n\nYour TaskRail verification code is ${code}.\nIt expires in 10 minutes.\n\nIf you did not sign up, ignore this email.`,
        html: `<p>Hi ${escapeHtml(name)},</p><p>Your TaskRail verification code is</p><p style="font-size:28px;font-weight:600;letter-spacing:6px">${code}</p><p>It expires in 10 minutes.</p><p style="color:#666">If you did not sign up, ignore this email.</p>`,
      });
      this.logger.log('Verification email sent');
      return true;
    } catch (err) {
      this.logger.error({ err: err instanceof Error ? err.message : String(err) }, 'Verification email failed');
      return false;
    }
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
