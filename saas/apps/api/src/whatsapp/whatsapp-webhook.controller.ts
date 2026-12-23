import { Body, Controller, Headers, Post, Req } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { WhatsappService } from './whatsapp.service';

/**
 * Webhook interno firmado de OpenWA: /internal/webhooks/openwa.
 * OpenWA envía `X-OpenWA-Signature: sha256=<hex>` sobre el cuerpo crudo,
 * `X-OpenWA-Event` y `X-OpenWA-Idempotency-Key`.
 */
@Controller('internal')
export class WhatsappWebhookController {
  constructor(private readonly whatsapp: WhatsappService) {}

  @Post('webhooks/openwa')
  async webhook(
    @Body() body: unknown,
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-openwa-signature') signature?: string,
    @Headers('x-openwa-idempotency-key') idempotencyKey?: string,
    @Headers('x-openwa-event') event?: string,
  ) {
    const raw = req.rawBody?.toString('utf8');
    return this.whatsapp.handleWebhook(body, signature ?? '', raw, idempotencyKey, event);
  }
}
