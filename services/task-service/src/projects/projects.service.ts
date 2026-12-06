import { Injectable, NotFoundException } from '@nestjs/common';
import type { Project } from '@prisma/client';
import { MembershipService } from '../membership/membership.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

const MANAGERS = ['OWNER', 'ADMIN'] as const;

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly membership: MembershipService,
  ) {}

  async list(teamId: string, userId: string): Promise<Project[]> {
    await this.membership.require(teamId, userId);
    return this.prisma.project.findMany({ where: { teamId }, orderBy: { createdAt: 'asc' } });
  }

  /** ADMIN or OWNER only. */
  async create(userId: string, input: { name: string; teamId: string }): Promise<Project> {
    await this.membership.require(input.teamId, userId, [...MANAGERS]);
    return this.prisma.project.create({ data: input });
  }

  /** ADMIN or OWNER only. Its tasks go with it (onDelete: Cascade). */
  async remove(userId: string, id: string): Promise<void> {
    const project = await this.prisma.project.findUnique({ where: { id } });
    if (!project) throw new NotFoundException('Project not found');
    await this.membership.require(project.teamId, userId, [...MANAGERS]);
    await this.prisma.project.delete({ where: { id } });
  }
}
