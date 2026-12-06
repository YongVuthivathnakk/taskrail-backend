import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { TeamRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AssignableRole } from './team.dto.js';
import { TaskServiceClient } from './task-service.client.js';
import { TeamCleanupService } from './team-cleanup.service.js';

export interface TeamView {
  id: string;
  name: string;
  role: TeamRole; // the caller's role in this team
  isDefault: boolean;
}

export interface MemberView {
  id: string;
  name: string;
  email: string;
  role: TeamRole;
}

const ROLE_ORDER: Record<TeamRole, number> = { OWNER: 0, ADMIN: 1, MEMBER: 2 };
const memberKey = (teamId: string, userId: string) => ({ userId_teamId: { userId, teamId } });

/** Teams and membership. Route guards decide who may call what; this class enforces the team rules. */
@Injectable()
export class TeamsService {
  private readonly logger = new Logger(TeamsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tasks: TaskServiceClient,
    private readonly cleanup: TeamCleanupService,
  ) {}

  /** The user's role in a team that is not deleted, or null. */
  async findMembership(teamId: string, userId: string): Promise<{ role: TeamRole } | null> {
    const row = await this.prisma.teamMember.findUnique({
      where: memberKey(teamId, userId),
      include: { team: true },
    });
    return row && !row.team.deletedAt ? { role: row.role } : null;
  }

  /** The user's teams, default team first, then oldest first. Deleted teams are left out. */
  async listTeams(userId: string): Promise<TeamView[]> {
    const rows = await this.prisma.teamMember.findMany({ where: { userId }, include: { team: true } });
    return rows
      .filter((r) => !r.team.deletedAt)
      .sort(
        (a, b) =>
          Number(b.team.isDefault) - Number(a.team.isDefault) ||
          a.team.createdAt.getTime() - b.team.createdAt.getTime(),
      )
      .map((r) => ({ id: r.team.id, name: r.team.name, role: r.role, isDefault: r.team.isDefault }));
  }

  /** The creator becomes the OWNER. */
  createTeam(userId: string, name: string, isDefault = false): Promise<TeamView> {
    return this.prisma.$transaction(async (tx) => {
      const team = await tx.team.create({ data: { name, isDefault } });
      await tx.teamMember.create({ data: { teamId: team.id, userId, role: 'OWNER' } });
      return { id: team.id, name: team.name, role: 'OWNER' as const, isDefault };
    });
  }

  /** Called on signup: every user gets a "My team" they own and cannot delete. */
  createDefaultTeam(userId: string): Promise<TeamView> {
    return this.createTeam(userId, 'My team', true);
  }

  async renameTeam(teamId: string, name: string, callerRole: TeamRole): Promise<TeamView> {
    const team = await this.prisma.team.update({ where: { id: teamId }, data: { name } });
    return { id: team.id, name: team.name, role: callerRole, isDefault: team.isDefault };
  }

  async listMembers(teamId: string): Promise<MemberView[]> {
    const rows = await this.prisma.teamMember.findMany({ where: { teamId }, include: { user: true } });
    return rows
      .map((r) => ({ id: r.user.id, name: r.user.name, email: r.user.email, role: r.role }))
      .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.name.localeCompare(b.name));
  }

  async addMember(teamId: string, email: string, role: AssignableRole): Promise<MemberView> {
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (!user) throw new NotFoundException('No user with that email. Ask them to register first.');
    const existing = await this.prisma.teamMember.findUnique({ where: memberKey(teamId, user.id) });
    if (existing) throw new ConflictException('Already a member of this team');
    await this.prisma.teamMember.create({ data: { teamId, userId: user.id, role } });
    return { id: user.id, name: user.name, email: user.email, role };
  }

  /** MEMBER <-> ADMIN. The owner's role never changes here: use transferOwnership. */
  async changeRole(teamId: string, userId: string, role: AssignableRole): Promise<MemberView> {
    const target = await this.getMember(teamId, userId);
    if (target.role === 'OWNER') {
      throw new ForbiddenException("The owner's role cannot be changed. Transfer ownership instead.");
    }
    const row = await this.prisma.teamMember.update({
      where: memberKey(teamId, userId),
      data: { role },
      include: { user: true },
    });
    return { id: row.user.id, name: row.user.name, email: row.user.email, role: row.role };
  }

  /**
   * Removes a member (ADMIN or OWNER) or lets the caller leave (any member).
   * The owner can do neither to themselves: they must transfer ownership first.
   */
  async removeMember(
    teamId: string,
    caller: { id: string; role: TeamRole },
    userId: string,
    requestId?: string,
  ): Promise<void> {
    const leaving = caller.id === userId;
    if (!leaving && caller.role === 'MEMBER') {
      throw new ForbiddenException('Only admins can remove members');
    }
    const target = await this.getMember(teamId, userId);
    if (target.role === 'OWNER') {
      throw new ForbiddenException(
        leaving ? 'The owner cannot leave. Transfer ownership first.' : 'The owner cannot be removed',
      );
    }
    await this.prisma.teamMember.delete({ where: memberKey(teamId, userId) });

    // Best effort: task-service clears their assignments in this team's projects.
    await this.tasks.unassignMember(teamId, userId, requestId).catch((err: unknown) =>
      this.logger.error({
        msg: 'Could not clear assignments of removed member',
        teamId,
        userId,
        requestId,
        err: err instanceof Error ? err.message : String(err),
      }),
    );
  }

  /**
   * One transaction: the old owner becomes ADMIN, then the new owner becomes OWNER (demote first,
   * so there is never a moment with two owners), then we check there is exactly one owner.
   * Any failure rolls back both changes.
   */
  async transferOwnership(teamId: string, ownerId: string, newOwnerId: string): Promise<void> {
    if (ownerId === newOwnerId) throw new BadRequestException('You already own this team');
    await this.prisma.$transaction(async (tx) => {
      const target = await tx.teamMember.findUnique({ where: memberKey(teamId, newOwnerId) });
      if (!target) throw new NotFoundException('The new owner must be a member of this team');
      await tx.teamMember.update({ where: memberKey(teamId, ownerId), data: { role: 'ADMIN' } });
      await tx.teamMember.update({ where: memberKey(teamId, newOwnerId), data: { role: 'OWNER' } });
      const owners = await tx.teamMember.count({ where: { teamId, role: 'OWNER' } });
      if (owners !== 1) throw new ConflictException('A team must have exactly one owner');
    });
  }

  /** Soft delete, then ask task-service to delete the team's projects (retried if it fails). */
  async deleteTeam(teamId: string, confirmName: string, requestId?: string): Promise<void> {
    const team = await this.prisma.team.findUnique({ where: { id: teamId } });
    if (!team || team.deletedAt) throw new NotFoundException('Team not found');
    if (team.isDefault) throw new BadRequestException('Your default team cannot be deleted');
    if (confirmName !== team.name) {
      throw new BadRequestException('Type the team name exactly to confirm');
    }
    await this.prisma.team.update({ where: { id: teamId }, data: { deletedAt: new Date() } });
    await this.cleanup.run(teamId, requestId);
  }

  private async getMember(teamId: string, userId: string) {
    const row = await this.prisma.teamMember.findUnique({ where: memberKey(teamId, userId) });
    if (!row) throw new NotFoundException('Not a member of this team');
    return row;
  }
}
