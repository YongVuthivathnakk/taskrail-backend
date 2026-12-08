// Notifications API through the real controllers, guards and NotificationsService. Prisma is an in-memory fake.
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import type { Notification } from '@prisma/client';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { FakePrisma } from '../../test/fake-prisma.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationsModule } from './notifications.module.js';

const KEY = 'test-internal-key';
const event = { userId: 'alice', teamId: 'team-1', type: 'TASK_ASSIGNED', message: 'You were assigned "Fix login"' };

describe('Notifications API', () => {
  let app: INestApplication<App>;
  let db: FakePrisma;
  let jwt: JwtService;

  beforeEach(async () => {
    process.env.INTERNAL_API_KEY = KEY;
    db = new FakePrisma();
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ global: true, secret: 'test-secret' }), PrismaModule, NotificationsModule],
    })
      .overrideProvider(PrismaService)
      .useValue(db)
      .compile();

    app = moduleRef.createNestApplication({ logger: false });
    // Same options as main.ts
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    jwt = moduleRef.get(JwtService);
  });

  afterEach(() => app.close());

  const as = (user: string) => ({ Authorization: `Bearer ${jwt.sign({ sub: user, typ: 'access' })}` });
  const http = () => request(app.getHttpServer());
  const seed = (userId: string, teamId = 'team-1') =>
    db.add({ userId, teamId, type: 'TASK_ASSIGNED', message: `for ${userId}` });

  describe('internal: POST /internal/notifications', () => {
    it('creates a notification with the right key', async () => {
      const res = await http().post('/internal/notifications').set('x-internal-api-key', KEY).send(event).expect(201);
      const body = res.body as Notification;
      expect(body).toMatchObject({ ...event, readAt: null });
      expect(db.rows).toHaveLength(1);
    });

    it('rejects a missing or wrong key', async () => {
      await http().post('/internal/notifications').send(event).expect(401);
      await http().post('/internal/notifications').set('x-internal-api-key', 'nope').send(event).expect(401);
      expect(db.rows).toHaveLength(0);
    });

    it('does not accept a user token instead of the key', async () => {
      await http().post('/internal/notifications').set(as('alice')).send(event).expect(401);
    });

    it.each([
      ['unknown type', { ...event, type: 'HELLO' }],
      ['empty message', { ...event, message: '' }],
      ['missing teamId', { userId: 'alice', type: 'TASK_ASSIGNED', message: 'x' }],
      ['extra field', { ...event, readAt: '2026-01-01' }],
    ])('400 on %s', async (_name, body) => {
      await http().post('/internal/notifications').set('x-internal-api-key', KEY).send(body).expect(400);
    });
  });

  describe('internal: DELETE /internal/teams/:teamId/notifications', () => {
    it("removes only that team's notifications", async () => {
      seed('alice', 'team-1');
      seed('bob', 'team-1');
      const kept = seed('alice', 'team-2');
      await http().delete('/internal/teams/team-1/notifications').set('x-internal-api-key', KEY).expect(204);
      expect(db.rows).toEqual([kept]);
    });

    it('needs the key', async () => {
      seed('alice');
      await http().delete('/internal/teams/team-1/notifications').expect(401);
      expect(db.rows).toHaveLength(1);
    });
  });

  describe('GET /notifications', () => {
    it("lists only the caller's notifications, newest first", async () => {
      const older = seed('alice');
      seed('bob');
      const newer = seed('alice', 'team-2');
      const res = await http().get('/notifications').set(as('alice')).expect(200);
      expect((res.body as Notification[]).map((n) => n.id)).toEqual([newer.id, older.id]);
    });

    it('needs an access token (not a refresh token)', async () => {
      await http().get('/notifications').expect(401);
      const refresh = jwt.sign({ sub: 'alice', typ: 'refresh' });
      await http().get('/notifications').set('Authorization', `Bearer ${refresh}`).expect(401);
    });
  });

  describe('PATCH /notifications/:id/read', () => {
    it('marks the notification read', async () => {
      const n = seed('alice');
      const res = await http().patch(`/notifications/${n.id}/read`).set(as('alice')).expect(200);
      expect((res.body as Notification).readAt).not.toBeNull();
      expect(db.rows[0].readAt).toBeInstanceOf(Date);
    });

    it('keeps the first readAt when called again', async () => {
      const n = seed('alice');
      await http().patch(`/notifications/${n.id}/read`).set(as('alice')).expect(200);
      const first = db.rows[0].readAt;
      await http().patch(`/notifications/${n.id}/read`).set(as('alice')).expect(200);
      expect(db.rows[0].readAt).toBe(first);
    });

    it("404 for someone else's notification", async () => {
      const n = seed('bob');
      await http().patch(`/notifications/${n.id}/read`).set(as('alice')).expect(404);
      expect(db.rows[0].readAt).toBeNull();
    });
  });

  describe('POST /notifications/read-all', () => {
    it("marks only the caller's unread notifications", async () => {
      seed('alice');
      seed('alice');
      seed('bob');
      await http().post('/notifications/read-all').set(as('alice')).expect(204);
      expect(db.rows.map((n) => [n.userId, n.readAt !== null])).toEqual([
        ['alice', true],
        ['alice', true],
        ['bob', false],
      ]);
    });
  });

  describe('DELETE /notifications/:id', () => {
    it('deletes the notification', async () => {
      const n = seed('alice');
      await http().delete(`/notifications/${n.id}`).set(as('alice')).expect(204);
      expect(db.rows).toHaveLength(0);
    });

    it("404 for someone else's or a missing notification", async () => {
      const n = seed('bob');
      await http().delete(`/notifications/${n.id}`).set(as('alice')).expect(404);
      await http().delete('/notifications/does-not-exist').set(as('alice')).expect(404);
      expect(db.rows).toHaveLength(1);
    });
  });

  describe('DELETE /notifications', () => {
    it("clears only the caller's notifications", async () => {
      seed('alice');
      seed('alice', 'team-2');
      const bobs = seed('bob');
      await http().delete('/notifications').set(as('alice')).expect(204);
      expect(db.rows).toEqual([bobs]);
    });
  });
});
