import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { BillingModule } from './billing/billing.module';
import { ConfigModule } from './config.module';
import { GoogleModule } from './google/google.module';
import { HealthModule } from './health/health.module';
import { MembersModule } from './members/members.module';
import { NotificationsModule } from './notifications/notifications.module';
import { OrdersModule } from './orders/orders.module';
import { PlatformModule } from './platform/platform.module';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './redis/redis.module';
import { SecurityMiddleware } from './common/security.middleware';
import { TenantsModule } from './tenants/tenants.module';
import { TrialsModule } from './trials/trials.module';
import { WhatsappModule } from './whatsapp/whatsapp.module';

@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    RedisModule,
    HealthModule,
    AuthModule,
    TenantsModule,
    GoogleModule,
    OrdersModule,
    MembersModule,
    WhatsappModule,
    NotificationsModule,
    PlatformModule,
    BillingModule,
    TrialsModule,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(SecurityMiddleware).forRoutes('*');
  }
}
