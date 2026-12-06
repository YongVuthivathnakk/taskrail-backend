import { Module } from '@nestjs/common';
import { InternalTeamsController } from './internal-teams.controller.js';
import { TaskServiceClient } from './task-service.client.js';
import { TeamCleanupService } from './team-cleanup.service.js';
import { TeamRolesGuard } from './team-roles.guard.js';
import { TeamsController } from './teams.controller.js';
import { TeamsService } from './teams.service.js';

@Module({
  controllers: [TeamsController, InternalTeamsController],
  providers: [TeamsService, TeamCleanupService, TaskServiceClient, TeamRolesGuard],
  exports: [TeamsService],
})
export class TeamsModule {}
