import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { TaskServiceClient } from './task-service.client.js';

const RETRY_EVERY_MS = 5 * 60_000;

/**
 * After a team is soft-deleted, task-service must delete its projects. If that call fails the
 * team stays deleted (cleanedUpAt stays null) and a timer retries every 5 minutes.
 */
@Injectable()
export class TeamCleanupService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TeamCleanupService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly tasks: TaskServiceClient,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => {
      this.retryPending().catch((err: unknown) =>
        this.logger.error({ msg: 'Team cleanup retry failed', err: errorMessage(err) }),
      );
    }, RETRY_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** Never throws: returns false and logs (with the request id) when task-service fails. */
  async run(teamId: string, requestId?: string): Promise<boolean> {
    try {
      await this.tasks.deleteTeamProjects(teamId, requestId);
      await this.prisma.team.update({ where: { id: teamId }, data: { cleanedUpAt: new Date() } });
      return true;
    } catch (err) {
      this.logger.error({
        msg: 'Team cleanup failed; will retry',
        teamId,
        requestId,
        err: errorMessage(err),
      });
      return false;
    }
  }

  /** Retries every deleted team whose cleanup has not succeeded yet. */
  async retryPending(): Promise<void> {
    const pending = await this.prisma.team.findMany({
      where: { deletedAt: { not: null }, cleanedUpAt: null },
      select: { id: true },
    });
    for (const team of pending) await this.run(team.id);
  }
}

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));
