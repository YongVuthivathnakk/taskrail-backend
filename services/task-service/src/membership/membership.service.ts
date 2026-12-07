import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { type TeamRole, UserServiceClient } from './user-service.client.js';

/** How long a looked-up role is trusted before asking user-service again. */
export const MEMBERSHIP_TTL_MS = 45_000;

/**
 * Checks team membership through user-service before any project or task is read or changed.
 * Roles are cached in memory for 45s per user+team. Non-membership is not cached, so a newly
 * added member gets access at once; a removed member is dropped from the cache by user-service's
 * unassign call, and a deleted team by the project cleanup call.
 */
@Injectable()
export class MembershipService {
  private readonly cache = new Map<string, { role: TeamRole; expiresAt: number }>();

  constructor(private readonly users: UserServiceClient) {}

  /**
   * The caller's role. Not a member -> 404 (outsiders cannot tell the team exists);
   * role not in `allowed` -> 403.
   */
  async require(teamId: string, userId: string, allowed?: TeamRole[]): Promise<TeamRole> {
    const role = await this.roleIn(teamId, userId);
    if (!role) throw new NotFoundException('Team not found');
    if (allowed && !allowed.includes(role)) {
      throw new ForbiddenException('Your role in this team cannot do this');
    }
    return role;
  }

  async roleIn(teamId: string, userId: string): Promise<TeamRole | null> {
    const key = `${userId}:${teamId}`;
    const hit = this.cache.get(key);
    if (hit && hit.expiresAt > Date.now()) return hit.role;

    const role = await this.users.getRole(teamId, userId);
    if (role) this.cache.set(key, { role, expiresAt: Date.now() + MEMBERSHIP_TTL_MS });
    else this.cache.delete(key);
    return role;
  }

  forget(teamId: string, userId: string): void {
    this.cache.delete(`${userId}:${teamId}`);
  }

  forgetTeam(teamId: string): void {
    for (const key of this.cache.keys()) if (key.endsWith(`:${teamId}`)) this.cache.delete(key);
  }
}
