import { Module } from '@nestjs/common';
import { InternalController } from './internal.controller.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';

// PrismaModule and JwtModule are global (app.module.ts).
@Module({
  controllers: [NotificationsController, InternalController],
  providers: [NotificationsService],
})
export class NotificationsModule {}
