import { Injectable, Logger } from '@nestjs/common';
import { getConfig } from '../config';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface EmailResult {
  ok: boolean;
  /** true cuando no hay proveedor configurado y el correo solo se registra en el log. */
  simulated?: boolean;
  error?: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Envío de correo transaccional (ADR-014 abierto: Resend cuando haya clave).
 * Sin proveedor configurado entra en modo simulado y solo registra en el log.
 */
@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  get isConfigured(): boolean {
    const config = getConfig();
    return Boolean(config.RESEND_API_KEY && config.MAIL_FROM);
  }

  async send(message: EmailMessage): Promise<EmailResult> {
    const to = (message.to ?? '').trim().toLowerCase();
    if (!EMAIL_RE.test(to)) return { ok: false, error: 'Destinatario inválido.' };

    const subject = (message.subject ?? '').trim();
    const text = (message.text ?? '').trim();
    if (!subject || !text) return { ok: false, error: 'Asunto y cuerpo son obligatorios.' };

    if (!this.isConfigured) {
      this.logger.log(`[modo simulado] correo a ${to} · ${subject}`);
      return { ok: true, simulated: true };
    }

    const config = getConfig();
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.RESEND_API_KEY}`,
        },
        body: JSON.stringify({ from: config.MAIL_FROM, to, subject, text }),
      });
      if (!res.ok) {
        const body = (await res.text()).slice(0, 300);
        this.logger.error(`Resend error ${res.status}: ${body}`);
        return { ok: false, error: `El proveedor de correo respondió ${res.status}.` };
      }
      return { ok: true };
    } catch (err) {
      this.logger.error(`Excepción enviando correo: ${err instanceof Error ? err.message : err}`);
      return { ok: false, error: 'No se pudo conectar con el proveedor de correo.' };
    }
  }
}
