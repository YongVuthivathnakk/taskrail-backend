import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Notification } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateNotificationDto } from './notification.dto.js';

/** The bell shows the newest ones; older ones are kept but not listed. */
const LIST_LIMIT = 100;

/** Every user route is scoped to the caller: someone else's notification is a 404, never a 403. */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(private readonly prisma: PrismaService) {}

  list(userId: string): Promise<Notification[]> {
    return this.prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: LIST_LIMIT,
    });
  }

  async create(dto: CreateNotificationDto): Promise<Notification> {
    const notification = await this.prisma.notification.create({ data: dto });
    // Ids and type only: the message can hold task titles.
    this.logger.log({ notificationId: notification.id, userId: dto.userId, type: dto.type }, 'Notification created');
    return notification;
  }

  async markRead(userId: string, id: string): Promise<Notification> {
    const notification = await this.own(userId, id);
    if (notification.readAt) return notification;
    return this.prisma.notification.update({ where: { id }, data: { readAt: new Date() } });
  }

  async markAllRead(userId: string): Promise<void> {
    await this.prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
  }

  async remove(userId: string, id: string): Promise<void> {
    const { count } = await this.prisma.notification.deleteMany({ where: { id, userId } });
    if (count === 0) throw new NotFoundException('Notification not found');
  }

  async clear(userId: string): Promise<void> {
    await this.prisma.notification.deleteMany({ where: { userId } });
  }

  /** A team was deleted (via task-service): drop its notifications for everyone. Safe to call again. */
  async removeTeam(teamId: string): Promise<void> {
    const { count } = await this.prisma.notification.deleteMany({ where: { teamId } });
    this.logger.log({ teamId, count }, 'Team notifications removed');
  }

  private async own(userId: string, id: string): Promise<Notification> {
    const notification = await this.prisma.notification.findFirst({ where: { id, userId } });
    if (!notification) throw new NotFoundException('Notification not found');
    return notification;
  }
}
