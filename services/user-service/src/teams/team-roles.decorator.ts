import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { TeamRole } from '@prisma/client';
import type { AuthRequest } from '../common/auth-request.js';

export const TEAM_ROLES_KEY = 'teamRoles';

/** Roles allowed on a team route, e.g. @TeamRoles('OWNER', 'ADMIN'). No roles = any member. */
export const TeamRoles = (...roles: TeamRole[]) => SetMetadata(TEAM_ROLES_KEY, roles);

/** The caller's membership in the team, loaded by TeamRolesGuard. */
export const Membership = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): { role: TeamRole } => {
    const membership = ctx.switchToHttp().getRequest<AuthRequest>().membership;
    if (!membership) throw new Error('Membership used on a route without TeamRolesGuard');
    return membership;
  },
);
