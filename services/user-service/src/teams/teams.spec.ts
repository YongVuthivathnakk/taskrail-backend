// Teams API through the real controllers, guards and service; Prisma is an in-memory fake and
// task-service is mocked. Each test starts from the same seed.
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { FakePrisma } from '../../test/fake-prisma.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { TaskServiceClient } from './task-service.client.js';
import { TeamCleanupService } from './team-cleanup.service.js';
import { TeamsModule } from './teams.module.js';

const SECRET = 'test-secret';
const INTERNAL_KEY = 'test-internal-key';
const T = 'team-platform'; // the team most tests act on
const DEFAULT = 'team-default'; // owner's default "My team"

// owner, admin, member, member2, outsider, newbie (registered, in no team)
const USERS = ['owner', 'admin', 'member', 'member2', 'outsider', 'newbie'] as const;
type UserId = (typeof USERS)[number];

describe('Teams API', () => {
  let app: INestApplication<App>;
  let db: FakePrisma;
  let jwt: JwtService;
  const tasks = { deleteTeamProjects: vi.fn(), unassignMember: vi.fn() };

  beforeEach(async () => {
    process.env.INTERNAL_API_KEY = INTERNAL_KEY;
    db = new FakePrisma();
    USERS.forEach((u) => db.addUser(u, u));
    db.addTeam(T, 'Platform');
    db.addMember(T, 'owner', 'OWNER');
    db.addMember(T, 'admin', 'ADMIN');
    db.addMember(T, 'member', 'MEMBER');
    db.addMember(T, 'member2', 'MEMBER');
    db.addTeam(DEFAULT, 'My team', true);
    db.addMember(DEFAULT, 'owner', 'OWNER');
    tasks.deleteTeamProjects.mockReset().mockResolvedValue(undefined);
    tasks.unassignMember.mockReset().mockResolvedValue(undefined);

    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ global: true, secret: SECRET }), PrismaModule, TeamsModule],
    })
      .overrideProvider(PrismaService)
      .useValue(db)
      .overrideProvider(TaskServiceClient)
      .useValue(tasks)
      .compile();

    app = moduleRef.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    jwt = moduleRef.get(JwtService);
  });

  afterEach(() => app.close());

  const auth = (user: UserId) => ({ Authorization: `Bearer ${jwt.sign({ sub: user, typ: 'access' })}` });
  const http = () => request(app.getHttpServer());

  it('rejects requests without a valid token', async () => {
    await http().get('/teams').expect(401);
    await http().get('/teams').set('Authorization', 'Bearer nope').expect(401);
  });

  describe('list and create', () => {
    it('lists only the caller’s teams, default first, with role and isDefault', async () => {
      const res = await http().get('/teams').set(auth('owner')).expect(200);
      expect(res.body).toEqual([
        { id: DEFAULT, name: 'My team', role: 'OWNER', isDefault: true },
        { id: T, name: 'Platform', role: 'OWNER', isDefault: false },
      ]);
      const member = await http().get('/teams').set(auth('member')).expect(200);
      expect(member.body).toEqual([{ id: T, name: 'Platform', role: 'MEMBER', isDefault: false }]);
    });

    it('makes the creator the OWNER', async () => {
      const res = await http().post('/teams').set(auth('newbie')).send({ name: '  Capstone ' }).expect(201);
      expect(res.body).toMatchObject({ name: 'Capstone', role: 'OWNER', isDefault: false });
      expect(db.role(res.body.id, 'newbie')).toBe('OWNER');
    });

    it('validates the name', async () => {
      await http().post('/teams').set(auth('newbie')).send({ name: '   ' }).expect(400);
    });
  });

  describe('role matrix', () => {
    // [description, method, path, body, expected status for OWNER / ADMIN / MEMBER]
    const cases: [string, 'get' | 'post' | 'patch' | 'delete', string, object, [number, number, number]][] = [
      ['rename', 'patch', `/teams/${T}`, { name: 'Renamed' }, [200, 200, 403]],
      ['list members', 'get', `/teams/${T}/members`, {}, [200, 200, 200]],
      ['add member', 'post', `/teams/${T}/members`, { email: 'newbie@test.dev', role: 'MEMBER' }, [201, 201, 403]],
      ['change role', 'patch', `/teams/${T}/members/member2`, { role: 'ADMIN' }, [200, 403, 403]],
      ['remove member', 'delete', `/teams/${T}/members/member2`, {}, [204, 204, 403]],
      ['transfer ownership', 'post', `/teams/${T}/transfer`, { newOwnerId: 'member2' }, [204, 403, 403]],
      ['delete team', 'delete', `/teams/${T}`, { confirmName: 'Platform' }, [204, 403, 403]],
    ];
    const roles: [UserId, number][] = [
      ['owner', 0],
      ['admin', 1],
      ['member', 2],
    ];

    for (const [name, method, path, body, expected] of cases) {
      for (const [user, i] of roles) {
        it(`${name}: ${user} -> ${expected[i]}`, async () => {
          await http()[method](path).set(auth(user)).send(body).expect(expected[i]);
        });
      }
      it(`${name}: non-member -> 404 (does not reveal the team)`, async () => {
        await http()[method](path).set(auth('outsider')).send(body).expect(404);
      });
    }

    it('unknown team -> 404', async () => {
      await http().get('/teams/does-not-exist/members').set(auth('owner')).expect(404);
    });
  });

  describe('members', () => {
    it('lists members with roles, owner first', async () => {
      const res = await http().get(`/teams/${T}/members`).set(auth('member')).expect(200);
      expect(res.body.map((m: { id: string; role: string }) => `${m.id}:${m.role}`)).toEqual([
        'owner:OWNER',
        'admin:ADMIN',
        'member:MEMBER',
        'member2:MEMBER',
      ]);
    });

    it('cannot add an owner, an unknown email or an existing member', async () => {
      const add = (body: object) => http().post(`/teams/${T}/members`).set(auth('admin')).send(body);
      await add({ email: 'newbie@test.dev', role: 'OWNER' }).expect(400);
      await add({ email: 'nobody@test.dev', role: 'MEMBER' }).expect(404);
      await add({ email: 'member@test.dev', role: 'MEMBER' }).expect(409);
    });

    it('nobody can change the owner’s role', async () => {
      await http().patch(`/teams/${T}/members/owner`).set(auth('owner')).send({ role: 'ADMIN' }).expect(403);
      expect(db.role(T, 'owner')).toBe('OWNER');
    });

    it('an admin cannot remove the owner', async () => {
      await http().delete(`/teams/${T}/members/owner`).set(auth('admin')).expect(403);
      expect(db.role(T, 'owner')).toBe('OWNER');
    });

    it('removing a member asks task-service to clear their assignments', async () => {
      await http().delete(`/teams/${T}/members/member`).set(auth('admin')).expect(204);
      expect(tasks.unassignMember.mock.calls[0]?.slice(0, 2)).toEqual([T, 'member']);
      expect(db.role(T, 'member')).toBeUndefined();
    });
  });

  describe('leaving', () => {
    it('a member can leave, and the team disappears from their list', async () => {
      await http().delete(`/teams/${T}/members/member`).set(auth('member')).expect(204);
      const res = await http().get('/teams').set(auth('member')).expect(200);
      expect(res.body).toEqual([]);
    });

    it('the owner cannot leave', async () => {
      const res = await http().delete(`/teams/${T}/members/owner`).set(auth('owner')).expect(403);
      expect(res.body.message).toBe('The owner cannot leave. Transfer ownership first.');
      expect(db.role(T, 'owner')).toBe('OWNER');
    });
  });

  describe('transfer ownership', () => {
    it('makes the target OWNER and the old owner ADMIN', async () => {
      await http().post(`/teams/${T}/transfer`).set(auth('owner')).send({ newOwnerId: 'member' }).expect(204);
      expect(db.role(T, 'member')).toBe('OWNER');
      expect(db.role(T, 'owner')).toBe('ADMIN');
      expect(db.data.members.filter((m) => m.teamId === T && m.role === 'OWNER')).toHaveLength(1);
    });

    it('is atomic: if a step fails, nothing changes', async () => {
      const update = db.teamMember.update;
      let calls = 0;
      // The first update (demote the owner) succeeds, the second (promote the target) fails.
      db.teamMember.update = (args) => (++calls === 2 ? Promise.reject(new Error('db down')) : update(args));

      await http().post(`/teams/${T}/transfer`).set(auth('owner')).send({ newOwnerId: 'member' }).expect(500);
      expect(db.role(T, 'owner')).toBe('OWNER');
      expect(db.role(T, 'member')).toBe('MEMBER');
    });

    it('the target must be a member', async () => {
      await http().post(`/teams/${T}/transfer`).set(auth('owner')).send({ newOwnerId: 'outsider' }).expect(404);
      expect(db.role(T, 'owner')).toBe('OWNER');
    });

    it('cannot transfer to yourself', async () => {
      await http().post(`/teams/${T}/transfer`).set(auth('owner')).send({ newOwnerId: 'owner' }).expect(400);
    });
  });

  describe('delete team', () => {
    it('requires the exact team name', async () => {
      await http().delete(`/teams/${T}`).set(auth('owner')).send({ confirmName: 'platform' }).expect(400);
      await http().delete(`/teams/${T}`).set(auth('owner')).send({}).expect(400);
      expect(db.getTeam(T)?.deletedAt).toBeNull();
    });

    it('the default team cannot be deleted', async () => {
      const res = await http()
        .delete(`/teams/${DEFAULT}`)
        .set(auth('owner'))
        .send({ confirmName: 'My team' })
        .expect(400);
      expect(res.body.message).toBe('Your default team cannot be deleted');
      expect(db.getTeam(DEFAULT)?.deletedAt).toBeNull();
    });

    it('soft-deletes, cleans up projects, and then the team is gone for everyone', async () => {
      await http().delete(`/teams/${T}`).set(auth('owner')).send({ confirmName: 'Platform' }).expect(204);
      expect(db.getTeam(T)?.deletedAt).toBeInstanceOf(Date);
      expect(tasks.deleteTeamProjects.mock.calls[0]?.[0]).toBe(T);
      expect(db.getTeam(T)?.cleanedUpAt).toBeInstanceOf(Date);

      const list = await http().get('/teams').set(auth('member')).expect(200);
      expect(list.body).toEqual([]);
      await http().get(`/teams/${T}/members`).set(auth('owner')).expect(404);
    });

    it('if cleanup fails the team stays deleted, and a retry finishes it', async () => {
      tasks.deleteTeamProjects.mockRejectedValueOnce(new Error('task-service down'));
      await http().delete(`/teams/${T}`).set(auth('owner')).send({ confirmName: 'Platform' }).expect(204);
      expect(db.getTeam(T)?.deletedAt).toBeInstanceOf(Date);
      expect(db.getTeam(T)?.cleanedUpAt).toBeNull();

      await app.get(TeamCleanupService).retryPending();
      expect(db.getTeam(T)?.cleanedUpAt).toBeInstanceOf(Date);
    });
  });

  describe('internal membership check', () => {
    const check = (user: string) => http().get(`/teams/${T}/members/${user}`);

    it('needs the internal API key', async () => {
      await check('member').expect(401);
      await check('member').set('x-internal-api-key', 'wrong').expect(401);
    });

    it('returns the role, or 404 for non-members', async () => {
      const res = await check('admin').set('x-internal-api-key', INTERNAL_KEY).expect(200);
      expect(res.body).toEqual({ role: 'ADMIN' });
      await check('outsider').set('x-internal-api-key', INTERNAL_KEY).expect(404);
    });
  });
});
