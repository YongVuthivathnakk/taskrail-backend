import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { TeamRole } from '@prisma/client';
import type { AuthRequest } from '../common/auth-request.js';
import { TEAM_ROLES_KEY } from './team-roles.decorator.js';
import { TeamsService } from './teams.service.js';

/**
 * Loads the caller's TeamMember row for the :id route param on every request.
 * Not a member (or the team is deleted) -> 404, so outsiders cannot tell whether a team exists.
 * Member with the wrong role -> 403. Routes without :id (list, create) pass through.
 */
@Injectable()
export class TeamRolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly teams: TeamsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthRequest>();
    const teamId = req.params.id;
    if (typeof teamId !== 'string' || !teamId) return true;
    if (!req.user) throw new UnauthorizedException();

    const membership = await this.teams.findMembership(teamId, req.user.id);
    if (!membership) throw new NotFoundException('Team not found');

    const roles = this.reflector.getAllAndOverride<TeamRole[] | undefined>(TEAM_ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (roles?.length && !roles.includes(membership.role)) {
      throw new ForbiddenException('Your role in this team cannot do this');
    }
    req.membership = membership;
    return true;
  }
}
