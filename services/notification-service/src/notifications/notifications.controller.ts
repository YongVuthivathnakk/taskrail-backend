import { Controller, Delete, Get, HttpCode, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/current-user.decorator.js';
import { JwtAuthGuard } from '../common/jwt-auth.guard.js';
import { NotificationsService } from './notifications.service.js';

/** The caller's own notifications. The user id comes from the access token, never from the request. */
@ApiTags('notifications')
@ApiBearerAuth()
@Controller('notifications')
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  /** GET /notifications : newest first. */
  @Get()
  list(@CurrentUser() userId: string) {
    return this.notifications.list(userId);
  }

  // Declared before ':id' routes so "read-all" is never taken as an id.
  @Post('read-all')
  @HttpCode(204)
  markAllRead(@CurrentUser() userId: string) {
    return this.notifications.markAllRead(userId);
  }

  @Patch(':id/read')
  markRead(@CurrentUser() userId: string, @Param('id') id: string) {
    return this.notifications.markRead(userId, id);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() userId: string, @Param('id') id: string) {
    return this.notifications.remove(userId, id);
  }

  @Delete()
  @HttpCode(204)
  clear(@CurrentUser() userId: string) {
    return this.notifications.clear(userId);
  }
}
