// In-memory stand-in for the parts of PrismaClient that NotificationsService uses, so the rules can be
// tested without a database. Supports only the queries the service makes.
import { randomUUID } from 'node:crypto';
import type { Notification } from '@prisma/client';

type Where = { id?: string; userId?: string; teamId?: string; readAt?: null };
type Data = Pick<Notification, 'userId' | 'teamId' | 'type' | 'message'>;

let clock = 0;

export class FakePrisma {
  rows: Notification[] = [];

  /** Seed one row; each call is one millisecond newer than the last. */
  add(data: Data & { id?: string }): Notification {
    const row = { id: data.id ?? randomUUID(), readAt: null, createdAt: new Date(Date.UTC(2026, 0, 1) + clock++), ...data };
    this.rows.push(row);
    return row;
  }

  private matching(where: Where): Notification[] {
    return this.rows.filter(
      (n) =>
        (where.id === undefined || n.id === where.id) &&
        (where.userId === undefined || n.userId === where.userId) &&
        (where.teamId === undefined || n.teamId === where.teamId) &&
        (where.readAt === undefined || n.readAt === where.readAt),
    );
  }

  notification = {
    findMany: ({ where, take }: { where: Where; orderBy: { createdAt: 'desc' }; take?: number }) =>
      Promise.resolve(
        this.matching(where)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(0, take)
          .map((n) => ({ ...n })),
      ),
    findFirst: ({ where }: { where: Where }) => {
      const row = this.matching(where)[0];
      return Promise.resolve(row ? { ...row } : null);
    },
    create: ({ data }: { data: Data }) => Promise.resolve({ ...this.add(data) }),
    update: ({ where, data }: { where: { id: string }; data: { readAt: Date } }) => {
      const row = this.rows.find((n) => n.id === where.id);
      if (!row) return Promise.reject(new Error('Record not found'));
      Object.assign(row, data);
      return Promise.resolve({ ...row });
    },
    updateMany: ({ where, data }: { where: Where; data: { readAt: Date } }) => {
      const rows = this.matching(where);
      rows.forEach((n) => Object.assign(n, data));
      return Promise.resolve({ count: rows.length });
    },
    deleteMany: ({ where }: { where: Where }) => {
      const gone = new Set(this.matching(where));
      this.rows = this.rows.filter((n) => !gone.has(n));
      return Promise.resolve({ count: gone.size });
    },
  };
}
