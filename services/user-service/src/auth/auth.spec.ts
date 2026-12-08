// Auth and /users/me through the real controllers, guard and services (real argon2 and JWT);
// Prisma is the in-memory fake.
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { FakePrisma } from '../../test/fake-prisma.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { UsersModule } from '../users/user.module.js';
import { AuthModule } from './auth.module.js';

const SECRET = 'test-secret';
const ALICE = { name: 'Alice', email: 'alice@test.dev', password: 'password123' };

interface AuthBody {
  accessToken: string;
  user: { id: string; name: string; email: string };
}
/** What the client keeps: the access token from the body and the refresh cookie. */
interface Session extends AuthBody {
  refreshToken: string;
}

/** The refresh cookie from a response's Set-Cookie header (the whole header line and the token). */
function refreshCookieOf(res: { headers: Record<string, unknown> }) {
  const lines = res.headers['set-cookie'];
  const line = (Array.isArray(lines) ? (lines as string[]) : []).find((l) => l.startsWith('taskrail_refresh='));
  return { line: line ?? '', token: line?.split(';')[0]?.split('=').slice(1).join('=') ?? '' };
}

describe('Auth API', () => {
  let app: INestApplication<App>;
  let db: FakePrisma;

  beforeEach(async () => {
    db = new FakePrisma();
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        JwtModule.register({ global: true, secret: SECRET }),
        PrismaModule,
        AuthModule,
        UsersModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(db)
      .compile();

    app = moduleRef.createNestApplication({ logger: false });
    // Same options as main.ts
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterEach(() => app.close());

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const register = async (body = ALICE): Promise<Session> => {
    const res = await http().post('/auth/register').send(body).expect(201);
    return { ...(res.body as AuthBody), refreshToken: refreshCookieOf(res).token };
  };
  const withCookie = (token: string) => ({ Cookie: `taskrail_refresh=${token}` });

  describe('register', () => {
    it('returns the access token and the user; no refresh token or hash in the body', async () => {
      const res = await http().post('/auth/register').send(ALICE).expect(201);
      expect(res.body).toEqual({
        accessToken: expect.any(String),
        user: { id: expect.any(String), name: 'Alice', email: 'alice@test.dev' },
      });
    });

    it('puts the refresh token in an httpOnly, SameSite=Strict cookie for /api/auth only', async () => {
      const res = await http().post('/auth/register').send(ALICE).expect(201);
      const { line, token } = refreshCookieOf(res);
      expect(token).toEqual(expect.any(String));
      expect(line).toContain('HttpOnly');
      expect(line).toContain('SameSite=Strict');
      expect(line).toContain('Path=/api/auth');
      expect(line).toContain('Expires=');
      expect(line).not.toContain('Secure'); // only with COOKIE_SECURE=true
    });

    it('stores an argon2 hash, never the password', async () => {
      await register();
      const stored = db.data.users[0]?.passwordHash ?? '';
      expect(stored).toMatch(/^\$argon2id\$/);
      expect(stored).not.toContain(ALICE.password);
    });

    it('creates the default team "My team" with the new user as OWNER', async () => {
      const { user } = await register();
      const [team] = db.data.teams;
      expect(team).toMatchObject({ name: 'My team', isDefault: true });
      expect(db.role(team?.id ?? '', user.id)).toBe('OWNER');
    });

    it('lowercases the email and refuses a duplicate with 409', async () => {
      const { user } = await register({ ...ALICE, email: 'Alice@Test.DEV' });
      expect(user.email).toBe('alice@test.dev');
      const res = await http().post('/auth/register').send(ALICE).expect(409);
      expect(res.body).toMatchObject({ message: 'Email already registered' });
    });

    it('validates the body (400)', async () => {
      await http().post('/auth/register').send({ ...ALICE, password: 'short' }).expect(400);
      await http().post('/auth/register').send({ ...ALICE, email: 'not-an-email' }).expect(400);
      await http().post('/auth/register').send({ ...ALICE, name: '   ' }).expect(400);
      await http().post('/auth/register').send({ ...ALICE, role: 'OWNER' }).expect(400);
    });
  });

  describe('login', () => {
    beforeEach(() => register());

    it('returns tokens for the right password (any email casing)', async () => {
      const res = await http()
        .post('/auth/login')
        .send({ email: 'ALICE@test.dev', password: ALICE.password })
        .expect(200);
      expect((res.body as AuthBody).user.email).toBe('alice@test.dev');
    });

    it('gives the same 401 for a wrong password and an unknown email', async () => {
      const wrong = await http()
        .post('/auth/login')
        .send({ email: ALICE.email, password: 'wrong-password' })
        .expect(401);
      const unknown = await http()
        .post('/auth/login')
        .send({ email: 'nobody@test.dev', password: 'wrong-password' })
        .expect(401);
      expect(wrong.body).toEqual(unknown.body);
      expect(wrong.body).toMatchObject({ message: 'Invalid email or password' });
    });
  });

  describe('refresh', () => {
    it('swaps the refresh cookie for a new access token and a new cookie', async () => {
      const { refreshToken } = await register();
      const res = await http().post('/auth/refresh').set(withCookie(refreshToken)).expect(200);
      expect(res.body).toEqual({ accessToken: expect.any(String) });
      expect(refreshCookieOf(res).token).toEqual(expect.any(String));
    });

    it('401 without the cookie; a body token is ignored', async () => {
      const { refreshToken } = await register();
      await http().post('/auth/refresh').expect(401);
      await http().post('/auth/refresh').send({ refreshToken }).expect(401);
    });

    it('refuses an access token or garbage in the cookie (401) and clears the cookie', async () => {
      const { accessToken } = await register();
      const res = await http().post('/auth/refresh').set(withCookie(accessToken)).expect(401);
      expect(refreshCookieOf(res).line).toContain('Expires=Thu, 01 Jan 1970');
      await http().post('/auth/refresh').set(withCookie('nope')).expect(401);
    });
  });

  describe('logout', () => {
    it('clears the refresh cookie (204)', async () => {
      const { refreshToken } = await register();
      const res = await http().post('/auth/logout').set(withCookie(refreshToken)).expect(204);
      const { line, token } = refreshCookieOf(res);
      expect(token).toBe('');
      expect(line).toContain('Expires=Thu, 01 Jan 1970');
      expect(line).toContain('Path=/api/auth');
    });
  });

  describe('GET /users/me', () => {
    it('returns the user and their teams with role and isDefault', async () => {
      const { accessToken, user } = await register();
      const res = await http().get('/users/me').set(bearer(accessToken)).expect(200);
      expect(res.body).toEqual({
        id: user.id,
        name: 'Alice',
        email: 'alice@test.dev',
        teams: [{ id: expect.any(String), name: 'My team', role: 'OWNER', isDefault: true }],
      });
    });

    it('needs an access token: none, garbage or a refresh token get 401', async () => {
      const { refreshToken } = await register();
      await http().get('/users/me').expect(401);
      await http().get('/users/me').set(bearer('nope')).expect(401);
      await http().get('/users/me').set(bearer(refreshToken)).expect(401);
    });

    it('treats a token for a deleted user as signed out (401)', async () => {
      const { accessToken } = await register();
      db.data.users = [];
      await http().get('/users/me').set(bearer(accessToken)).expect(401);
    });
  });
});
