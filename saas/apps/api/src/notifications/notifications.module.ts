import { Module } from '@nestjs/common';
import { UsageModule } from '../usage/usage.module';
import { NotificationsService } from './notifications.service';

@Module({
  imports: [UsageModule],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
