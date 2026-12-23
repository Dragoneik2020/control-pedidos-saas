import { Module } from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { OutboxQueueService } from './outbox-queue.service';

@Module({
  providers: [OutboxQueueService, NotificationsService],
  exports: [OutboxQueueService, NotificationsService],
})
export class NotificationsModule {}
