import { Injectable, Logger } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';

export interface MercadoPagoPreferenceResult {
  ok: boolean;
  preferenceId?: string;
  error?: string;
}

/** Servicio del proveedor de pagos (Mercado Pago). En modo simulado no hay credenciales. */
@Injectable()
export class MercadoPagoService {
  private readonly logger = new Logger(MercadoPagoService.name);
  private readonly accessToken: string;
  private readonly webhookSecret: string;

  constructor() {
    this.accessToken = process.env.MERCADO_PAGO_ACCESS_TOKEN ?? '';
    this.webhookSecret = process.env.MERCADO_PAGO_WEBHOOK_SECRET ?? '';
  }

  /** Indica si hay credenciales completas (token y secret de webhook). */
  get isConfigured(): boolean {
    return this.accessToken.length > 0 && this.webhookSecret.length > 0;
  }

  /** Crea una preferencia de pago en Mercado Pago (modo simulado si no hay credenciales). */
  async createPreference(
    tenantId: string,
    planCode: string,
    successUrl: string,
    failureUrl: string,
  ): Promise<MercadoPagoPreferenceResult> {
    if (!this.isConfigured) {
      this.logger.warn('Mercado Pago no está configurado; modo simulado.');
      return { ok: true, preferenceId: `mock-${tenantId}-${planCode}` };
    }

    try {
      const res = await fetch('https://api.mercadopago.com/v1/preferences', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.accessToken}`,
        },
        body: JSON.stringify({
          items: [
            {
              title: `Plan ${planCode}`,
              quantity: 1,
              unit_price: 0,
              currency_id: 'CLP',
            },
          ],
          back_urls: { success: successUrl, failure: failureUrl, pending: successUrl },
          auto_return: 'all',
        }),
      });

      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { message?: string };
        this.logger.error(`Mercado Pago error ${res.status}: ${JSON.stringify(err)}`);
        return { ok: false, error: err.message ?? 'Error creando la preferencia.' };
      }

      const data = (await res.json()) as { id: string };
      return { ok: true, preferenceId: data.id };
    } catch (err) {
      this.logger.error(`Excepción de Mercado Pago: ${err instanceof Error ? err.message : err}`);
      return { ok: false, error: 'Error conectando con Mercado Pago.' };
    }
  }

  /** Verifica la firma HMAC-SHA256 del webhook (modo simulado solo fuera de producción). */
  verifyWebhookSignature(body: string, signature: string): boolean {
    if (!this.isConfigured) return process.env.NODE_ENV !== 'production';
    try {
      const expected = createHmac('sha256', this.webhookSecret).update(body).digest('hex');
      const expectedBuf = Buffer.from(expected, 'hex');
      const signatureBuf = Buffer.from(signature);
      return expectedBuf.length === signatureBuf.length && timingSafeEqual(expectedBuf, signatureBuf);
    } catch {
      return false;
    }
  }
}
