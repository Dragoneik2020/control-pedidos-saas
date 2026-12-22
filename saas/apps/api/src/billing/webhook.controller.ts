import { Body, Controller, Headers, Post, Query } from '@nestjs/common';
import { PlatformService } from '../platform/platform.service';

/** Webhook interno firmado del proveedor de pagos: /internal/webhooks/billing. */
@Controller('internal')
export class BillingWebhookController {
  constructor(private readonly platform: PlatformService) {}

  @Post('webhooks/billing')
  async webhook(
    @Body() body: unknown,
    @Query('signature') signature?: string,
    @Headers('x-mercadopago-signature') headerSignature?: string,
  ) {
    return this.platform.handleWebhook(body, signature ?? headerSignature ?? '');
  }
}
