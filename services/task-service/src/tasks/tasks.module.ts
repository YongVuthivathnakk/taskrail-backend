import { Module } from '@nestjs/common';
import { InternalModule } from '../internal/internal.module.js';
import { TasksController } from './tasks.controller.js';
import { TasksService } from './tasks.service.js';

// PrismaModule and MembershipModule are global (app.module.ts); InternalModule gives NotificationClient.
@Module({
  imports: [InternalModule],
  controllers: [TasksController],
  providers: [TasksService],
})
export class TasksModule {}
