import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { HealthController } from './health.controller';
import { MetricsController } from './metrics.controller';
import { MetricsService } from './metrics.service';

@Module({
  imports: [NotificationsModule],
  controllers: [HealthController, MetricsController],
  providers: [MetricsService],
})
export class HealthModule {}
