import { Controller, Delete, HttpCode, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { type AuthRequest, requestIdOf } from '../common/auth-request.js';
import { InternalApiKeyGuard } from '../common/internal-api-key.guard.js';
import { MembershipService } from '../membership/membership.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationClient } from './notification.client.js';

/**
 * Called by user-service only (INTERNAL_API_KEY). Not routed by the gateway, which only
 * forwards /api/projects and /api/tasks to this service.
 */
@ApiExcludeController()
@Controller('internal/teams/:teamId')
@UseGuards(InternalApiKeyGuard)
export class InternalController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly membership: MembershipService,
    private readonly notifications: NotificationClient,
  ) {}

  /** A team was deleted: remove its projects (tasks cascade). Safe to call again (retries). */
  @Delete('projects')
  @HttpCode(204)
  async deleteTeamProjects(@Param('teamId') teamId: string, @Req() req: AuthRequest) {
    await this.prisma.project.deleteMany({ where: { teamId } });
    this.membership.forgetTeam(teamId);
    await this.notifications.removeTeamNotifications(teamId, requestIdOf(req));
  }

  /** A member was removed from the team: unassign them from the team's tasks. */
  @Post('members/:userId/unassign')
  @HttpCode(204)
  async unassignMember(@Param('teamId') teamId: string, @Param('userId') userId: string) {
    await this.prisma.task.updateMany({
      where: { assigneeId: userId, project: { teamId } },
      data: { assigneeId: null },
    });
    this.membership.forget(teamId, userId);
  }
}
