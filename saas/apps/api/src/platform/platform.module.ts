import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EmailModule } from '../email/email.module';
import { WhatsappModule } from '../whatsapp/whatsapp.module';
import { MercadoPagoModule } from '../billing/mercado-pago.module';
import { TrialsModule } from '../trials/trials.module';
import { UsageModule } from '../usage/usage.module';
import { PlatformController } from './platform.controller';
import { PlatformGuard } from './platform.guard';
import { PlatformService } from './platform.service';

@Module({
  imports: [AuthModule, EmailModule, WhatsappModule, MercadoPagoModule, TrialsModule, UsageModule],
  controllers: [PlatformController],
  providers: [PlatformService, PlatformGuard],
  exports: [PlatformService],
})
export class PlatformModule {}
