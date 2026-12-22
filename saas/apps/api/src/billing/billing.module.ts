import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PlatformModule } from '../platform/platform.module';
import { BillingController } from './billing.controller';
import { BillingWebhookController } from './webhook.controller';

@Module({
  imports: [AuthModule, PlatformModule],
  controllers: [BillingController, BillingWebhookController],
})
export class BillingModule {}
