import { Body, Controller, Delete, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { InternalApiKeyGuard } from '../common/internal-api-key.guard.js';
import { CreateNotificationDto } from './notification.dto.js';
import { NotificationsService } from './notifications.service.js';

/**
 * Called by task-service only (INTERNAL_API_KEY). Not routed by the gateway, which only
 * forwards /api/notifications to this service.
 */
@ApiExcludeController()
@Controller('internal')
@UseGuards(InternalApiKeyGuard)
export class InternalController {
  constructor(private readonly notifications: NotificationsService) {}

  /** A task event (TASK_ASSIGNED, TASK_COMPLETED) for one user. */
  @Post('notifications')
  create(@Body() dto: CreateNotificationDto) {
    return this.notifications.create(dto);
  }

  /** A team was deleted: remove its notifications. */
  @Delete('teams/:teamId/notifications')
  @HttpCode(204)
  removeTeam(@Param('teamId') teamId: string) {
    return this.notifications.removeTeam(teamId);
  }
}
