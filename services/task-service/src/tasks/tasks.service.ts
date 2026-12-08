import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Project, Task } from '@prisma/client';
import { NotificationClient } from '../internal/notification.client.js';
import { MembershipService } from '../membership/membership.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateTaskDto, TaskStatus, UpdateTaskDto } from './task.dto.js';

/**
 * Tasks of a project. Any member of the project's team can read and change them (no role check);
 * outsiders get 404. Order inside a column is `position` (fractional ranking, see API.md).
 */
@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly membership: MembershipService,
    private readonly notifications: NotificationClient,
  ) {}

  async list(projectId: string, userId: string): Promise<Task[]> {
    await this.projectFor(projectId, userId);
    return this.prisma.task.findMany({
      where: { projectId },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async create(userId: string, dto: CreateTaskDto, requestId?: string): Promise<Task> {
    const project = await this.projectFor(dto.projectId, userId);
    if (dto.assigneeId) await this.checkAssignee(project.teamId, dto.assigneeId);
    const status = dto.status ?? 'TODO';
    const task = await this.prisma.task.create({
      data: {
        projectId: project.id,
        title: dto.title,
        description: dto.description ?? null,
        status,
        priority: dto.priority ?? 'MEDIUM',
        position: dto.position ?? (await this.bottomOf(project.id, status)),
        dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
        assigneeId: dto.assigneeId ?? null,
        createdById: userId,
      },
    });
    this.notify(project.teamId, null, task, requestId);
    return task;
  }

  async update(userId: string, id: string, dto: UpdateTaskDto, requestId?: string): Promise<Task> {
    const { project, ...before } = await this.taskFor(id, userId);
    if (dto.assigneeId) await this.checkAssignee(project.teamId, dto.assigneeId);
    // Moved to another column without a position: put it at the bottom of that column.
    const movedColumn = dto.status !== undefined && dto.status !== before.status;
    const position =
      dto.position ?? (movedColumn && dto.status ? await this.bottomOf(project.id, dto.status) : undefined);
    const task = await this.prisma.task.update({
      where: { id },
      data: {
        title: dto.title,
        description: dto.description,
        status: dto.status,
        priority: dto.priority,
        position,
        // undefined = leave as is, null = clear
        dueDate: dto.dueDate === undefined ? undefined : dto.dueDate && new Date(dto.dueDate),
        assigneeId: dto.assigneeId,
      },
    });
    this.notify(project.teamId, before, task, requestId);
    return task;
  }

  async remove(userId: string, id: string): Promise<void> {
    await this.taskFor(id, userId);
    await this.prisma.task.delete({ where: { id } });
  }

  /** The project, if the user is in its team (else 404). */
  private async projectFor(projectId: string, userId: string): Promise<Project> {
    const project = await this.prisma.project.findUnique({ where: { id: projectId } });
    if (!project) throw new NotFoundException('Project not found');
    await this.membership.require(project.teamId, userId);
    return project;
  }

  /** The task with its project, if the user is in the project's team (else 404). */
  private async taskFor(id: string, userId: string): Promise<Task & { project: Project }> {
    const task = await this.prisma.task.findUnique({ where: { id }, include: { project: true } });
    if (!task) throw new NotFoundException('Task not found');
    await this.membership.require(task.project.teamId, userId);
    return task;
  }

  /** The assignee must be in the project's team (asked to user-service through MembershipService). */
  private async checkAssignee(teamId: string, assigneeId: string): Promise<void> {
    if (!(await this.membership.roleIn(teamId, assigneeId))) {
      throw new BadRequestException("Assignee must be a member of this project's team");
    }
  }

  /** Highest position in the column + 1, or 0 for an empty column. */
  private async bottomOf(projectId: string, status: TaskStatus): Promise<number> {
    const last = await this.prisma.task.findFirst({
      where: { projectId, status },
      orderBy: { position: 'desc' },
    });
    return last ? last.position + 1 : 0;
  }

  /**
   * Task events for notification-service, sent in the background (best effort: never fails or
   * slows the request). TASK_ASSIGNED to a new assignee; TASK_COMPLETED to the creator and the
   * assignee when an existing task moves to DONE.
   */
  private notify(teamId: string, before: Task | null, after: Task, requestId?: string): void {
    const send = (userId: string, type: 'TASK_ASSIGNED' | 'TASK_COMPLETED', message: string) =>
      void this.notifications.sendTaskEvent({ userId, teamId, type, message }, requestId);

    if (after.assigneeId && after.assigneeId !== before?.assigneeId) {
      send(after.assigneeId, 'TASK_ASSIGNED', `You were assigned "${after.title}"`);
    }
    if (before && after.status === 'DONE' && before.status !== 'DONE') {
      const recipients = new Set([after.createdById, after.assigneeId].filter((u): u is string => !!u));
      recipients.forEach((u) => send(u, 'TASK_COMPLETED', `"${after.title}" was moved to Done`));
    }
  }
}
