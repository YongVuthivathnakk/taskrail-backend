// Tasks API through the real controller, guard, TasksService and MembershipService. Prisma is an
// in-memory fake; user-service (roles) and notification-service (events) are mocked.
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import type { Task } from '@prisma/client';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { FakePrisma } from '../../test/fake-prisma.js';
import { NotificationClient, type TaskEvent } from '../internal/notification.client.js';
import { MembershipModule } from '../membership/membership.module.js';
import { type TeamRole, UserServiceClient } from '../membership/user-service.client.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { TasksModule } from './tasks.module.js';

const TEAM = 'team-1';
const P = 'project-1';
// Team members; "outsider" is in no team.
const ROLES: Record<string, TeamRole> = { owner: 'OWNER', alice: 'MEMBER', bob: 'MEMBER' };

describe('Tasks API', () => {
  let app: INestApplication<App>;
  let db: FakePrisma;
  let jwt: JwtService;
  const users = { getRole: vi.fn((teamId: string, userId: string) => Promise.resolve(teamId === TEAM ? (ROLES[userId] ?? null) : null)) };
  const events = vi.fn<(event: TaskEvent) => Promise<void>>();

  beforeEach(async () => {
    db = new FakePrisma();
    db.addProject(P, TEAM, 'Platform');
    db.addProject('project-other', 'team-other');
    events.mockReset().mockResolvedValue(undefined);

    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ global: true, secret: 'test-secret' }), PrismaModule, MembershipModule, TasksModule],
    })
      .overrideProvider(PrismaService)
      .useValue(db)
      .overrideProvider(UserServiceClient)
      .useValue(users)
      .overrideProvider(NotificationClient)
      .useValue({ sendTaskEvent: events, removeTeamNotifications: vi.fn() })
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
  const create = async (user: string, body: Record<string, unknown>) =>
    (await http().post('/tasks').set(as(user)).send({ projectId: P, ...body }).expect(201)).body as Task;
  const patch = (user: string, id: string, body: Record<string, unknown>) =>
    http().patch(`/tasks/${id}`).set(as(user)).send(body);
  const sentTo = () => events.mock.calls.map(([e]) => `${e.type}:${e.userId}`);

  it('needs an access token', async () => {
    await http().get(`/tasks?projectId=${P}`).expect(401);
  });

  describe('list', () => {
    it('returns the project tasks ordered by position', async () => {
      await create('alice', { title: 'second', position: 2 });
      await create('alice', { title: 'first', position: 1 });
      const res = await http().get(`/tasks?projectId=${P}`).set(as('bob')).expect(200);
      expect((res.body as Task[]).map((t) => t.title)).toEqual(['first', 'second']);
    });

    it('404 for an outsider or an unknown project, 400 without projectId', async () => {
      await http().get(`/tasks?projectId=${P}`).set(as('outsider')).expect(404);
      await http().get('/tasks?projectId=nope').set(as('alice')).expect(404);
      await http().get('/tasks').set(as('alice')).expect(400);
    });
  });

  describe('create', () => {
    it('any member can create; defaults TODO / MEDIUM, creator recorded', async () => {
      const task = await create('alice', { title: '  Write tests  ' });
      expect(task).toMatchObject({
        title: 'Write tests',
        status: 'TODO',
        priority: 'MEDIUM',
        createdById: 'alice',
        assigneeId: null,
        dueDate: null,
        position: 0,
      });
    });

    it('without a position, goes to the bottom of its column', async () => {
      await create('alice', { title: 'a', position: 5 });
      expect((await create('alice', { title: 'b' })).position).toBe(6);
      expect((await create('alice', { title: 'c', status: 'DONE' })).position).toBe(0);
    });

    it('validates the body (400)', async () => {
      const post = (body: Record<string, unknown>) =>
        http().post('/tasks').set(as('alice')).send({ projectId: P, title: 'x', ...body });
      await post({ title: '   ' }).expect(400);
      await post({ status: 'BLOCKED' }).expect(400);
      await post({ priority: 'URGENT' }).expect(400);
      await post({ dueDate: 'tomorrow' }).expect(400);
      await post({ createdById: 'bob' }).expect(400); // not a client field
    });

    it('404 for an outsider; tasks of another team stay hidden', async () => {
      await http().post('/tasks').set(as('outsider')).send({ projectId: P, title: 'x' }).expect(404);
      await http().post('/tasks').set(as('alice')).send({ projectId: 'project-other', title: 'x' }).expect(404);
    });
  });

  describe('assignee', () => {
    it('must be in the project team (400), else TASK_ASSIGNED goes to them', async () => {
      const res = await http()
        .post('/tasks')
        .set(as('alice'))
        .send({ projectId: P, title: 'x', assigneeId: 'outsider' })
        .expect(400);
      expect(res.body).toMatchObject({ message: "Assignee must be a member of this project's team" });
      expect(events).not.toHaveBeenCalled();

      await create('alice', { title: 'Deploy', assigneeId: 'bob' });
      expect(events.mock.calls[0]?.[0]).toEqual({
        userId: 'bob',
        teamId: TEAM,
        type: 'TASK_ASSIGNED',
        message: 'You were assigned "Deploy"',
      });
    });

    it('notifies only when the assignee changes; null unassigns', async () => {
      const task = await create('alice', { title: 'x', assigneeId: 'bob' });
      events.mockClear();
      await patch('alice', task.id, { assigneeId: 'bob', title: 'y' }).expect(200);
      expect(events).not.toHaveBeenCalled();
      await patch('alice', task.id, { assigneeId: 'owner' }).expect(200);
      expect(sentTo()).toEqual(['TASK_ASSIGNED:owner']);
      const res = await patch('alice', task.id, { assigneeId: null }).expect(200);
      expect((res.body as Task).assigneeId).toBeNull();
    });
  });

  describe('update', () => {
    it('drag and drop: { status, position } is stored as sent', async () => {
      const task = await create('alice', { title: 'x' });
      const res = await patch('bob', task.id, { status: 'IN_PROGRESS', position: 0.5 }).expect(200);
      expect(res.body).toMatchObject({ status: 'IN_PROGRESS', position: 0.5 });
    });

    it('a status change without position moves it to the bottom of the new column', async () => {
      await create('alice', { title: 'done-1', status: 'DONE', position: 3 });
      const task = await create('alice', { title: 'x', position: 9 });
      expect((await patch('alice', task.id, { status: 'DONE' }).expect(200)).body).toMatchObject({ position: 4 });
      // same column, no position: stays where it is
      expect((await patch('alice', task.id, { title: 'y' }).expect(200)).body).toMatchObject({ position: 4 });
    });

    it('null clears nullable fields; title, status and position cannot be null (400)', async () => {
      const task = await create('alice', { title: 'x', description: 'd', dueDate: '2026-12-10T00:00:00.000Z' });
      const res = await patch('alice', task.id, { description: null, dueDate: null }).expect(200);
      expect(res.body).toMatchObject({ description: null, dueDate: null, title: 'x' });
      await patch('alice', task.id, { title: null }).expect(400);
      await patch('alice', task.id, { status: null }).expect(400);
      await patch('alice', task.id, { position: null }).expect(400);
    });

    it('moving to DONE notifies the creator and the assignee once each', async () => {
      const task = await create('alice', { title: 'Ship it', assigneeId: 'bob' });
      events.mockClear();
      await patch('bob', task.id, { status: 'DONE' }).expect(200);
      expect(sentTo().sort()).toEqual(['TASK_COMPLETED:alice', 'TASK_COMPLETED:bob']);

      events.mockClear();
      await patch('bob', task.id, { title: 'Shipped' }).expect(200); // already DONE: no new event
      expect(events).not.toHaveBeenCalled();

      const own = await create('alice', { title: 'Solo', assigneeId: 'alice' });
      events.mockClear();
      await patch('alice', own.id, { status: 'DONE' }).expect(200);
      expect(sentTo()).toEqual(['TASK_COMPLETED:alice']);
    });

    it('404 for an outsider or an unknown task', async () => {
      const task = await create('alice', { title: 'x' });
      await patch('outsider', task.id, { title: 'y' }).expect(404);
      await patch('alice', 'nope', { title: 'y' }).expect(404);
    });
  });

  describe('delete', () => {
    it('any member can delete; outsiders get 404', async () => {
      const task = await create('alice', { title: 'x' });
      await http().delete(`/tasks/${task.id}`).set(as('outsider')).expect(404);
      await http().delete(`/tasks/${task.id}`).set(as('bob')).expect(204);
      expect(db.getTask(task.id)).toBeUndefined();
      await http().delete(`/tasks/${task.id}`).set(as('bob')).expect(404);
    });
  });
});

describe('NotificationClient', () => {
  const event: TaskEvent = { userId: 'bob', teamId: TEAM, type: 'TASK_ASSIGNED', message: 'hi' };
  afterEach(() => vi.unstubAllGlobals());

  it('posts the event to the internal endpoint with the internal key', async () => {
    process.env.INTERNAL_API_KEY = 'k';
    const fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 201 })));
    vi.stubGlobal('fetch', fetchMock);
    await new NotificationClient().sendTaskEvent(event, 'req-1');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/api\/internal\/notifications$/);
    expect(init).toMatchObject({ method: 'POST', body: JSON.stringify(event) });
    expect(init.headers).toMatchObject({ 'x-internal-api-key': 'k', 'x-request-id': 'req-1' });
  });

  it('never throws when notification-service is down or refuses', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('ECONNREFUSED'))));
    await expect(new NotificationClient().sendTaskEvent(event)).resolves.toBeUndefined();
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(null, { status: 500 }))));
    await expect(new NotificationClient().sendTaskEvent(event)).resolves.toBeUndefined();
  });
});
