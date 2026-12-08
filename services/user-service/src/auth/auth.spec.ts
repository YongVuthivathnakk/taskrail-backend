// Auth and /users/me through the real controllers, guard and services (real argon2, JWT and code
// hashing); Prisma is the in-memory fake and the mail sender is mocked so tests can read the code.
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
import { MailService } from './mail.service.js';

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
  const sendCode = vi.fn<(to: string, name: string, code: string) => Promise<boolean>>();

  beforeEach(async () => {
    db = new FakePrisma();
    sendCode.mockReset().mockResolvedValue(true);
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, load: [() => ({ JWT_SECRET: SECRET })] }),
        JwtModule.register({ global: true, secret: SECRET }),
        PrismaModule,
        AuthModule,
        UsersModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(db)
      .overrideProvider(MailService)
      .useValue({ sendVerificationCode: sendCode })
      .compile();

    app = moduleRef.createNestApplication({ logger: false });
    // Same options as main.ts
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterEach(() => app.close());

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  /** The code in the last email sent (to `email`, if given). */
  const lastCode = (email?: string) => {
    const call = sendCode.mock.calls.filter(([to]) => !email || to === email).at(-1);
    return call?.[2] ?? '';
  };
  const signUp = (body = ALICE) => http().post('/auth/register').send(body).expect(201);
  const verify = (email: string, code: string) => http().post('/auth/verify-email').send({ email, code });
  /** Sign up and verify the emailed code: a signed-in session, like the browser after signup. */
  const register = async (body = ALICE): Promise<Session> => {
    await signUp(body);
    const email = body.email.toLowerCase();
    const res = await verify(email, lastCode(email)).expect(200);
    return { ...(res.body as AuthBody), refreshToken: refreshCookieOf(res).token };
  };
  const otpOf = (email: string) => db.otp(db.data.users.find((u) => u.email === email)?.id ?? '');
  /** Pretend the last code was sent more than 60 s ago, so a new one may be sent. */
  const allowResend = (email: string) => {
    const otp = otpOf(email);
    if (otp) otp.sentAt = new Date(Date.now() - 61_000);
  };
  const withCookie = (token: string) => ({ Cookie: `taskrail_refresh=${token}` });

  describe('register', () => {
    it('does not sign in: no token, no cookie; emails a 6-digit code', async () => {
      const res = await signUp();
      expect(res.body).toEqual({ email: 'alice@test.dev', verificationRequired: true });
      expect(refreshCookieOf(res).line).toBe('');
      expect(sendCode).toHaveBeenCalledWith('alice@test.dev', 'Alice', expect.stringMatching(/^\d{6}$/));
      expect(db.data.users[0]?.emailVerifiedAt).toBeNull();
    });

    it('stores only a hash of the code, valid for 10 minutes', async () => {
      await signUp();
      const otp = otpOf(ALICE.email);
      expect(otp?.codeHash).toMatch(/^[0-9a-f]{64}$/);
      expect(otp?.codeHash).not.toContain(lastCode());
      const ttl = (otp?.expiresAt.getTime() ?? 0) - Date.now();
      expect(ttl).toBeGreaterThan(9 * 60_000);
      expect(ttl).toBeLessThanOrEqual(10 * 60_000);
    });

    it('still creates the account if the email cannot be sent (the user can resend)', async () => {
      sendCode.mockResolvedValue(false);
      await signUp();
      expect(db.data.users).toHaveLength(1);
    });

    it('stores an argon2 hash, never the password', async () => {
      await signUp();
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

  describe('verify-email', () => {
    beforeEach(() => signUp());
    /** A 6-digit code that is not the one emailed. */
    const wrongCode = () => (lastCode() === '000000' ? '111111' : '000000');

    it('the right code signs in: { accessToken, user }, no refresh token in the body', async () => {
      const res = await verify(ALICE.email, lastCode()).expect(200);
      expect(res.body).toEqual({
        accessToken: expect.any(String),
        user: { id: expect.any(String), name: 'Alice', email: 'alice@test.dev' },
      });
      expect(db.data.users[0]?.emailVerifiedAt).toBeInstanceOf(Date);
      expect(otpOf(ALICE.email)).toBeUndefined();
    });

    it('puts the refresh token in an httpOnly, SameSite=Strict cookie for /api/auth only', async () => {
      const res = await verify(ALICE.email, lastCode()).expect(200);
      const { line, token } = refreshCookieOf(res);
      expect(token).toEqual(expect.any(String));
      expect(line).toContain('HttpOnly');
      expect(line).toContain('SameSite=Strict');
      expect(line).toContain('Path=/api/auth');
      expect(line).toContain('Expires=');
      expect(line).not.toContain('Secure'); // only with COOKIE_SECURE=true
    });

    it('a wrong code is a 400 and counts as an attempt', async () => {
      const res = await verify(ALICE.email, wrongCode()).expect(400);
      expect(res.body).toMatchObject({ message: 'Invalid code' });
      expect(otpOf(ALICE.email)?.attempts).toBe(1);
      expect(db.data.users[0]?.emailVerifiedAt).toBeNull();
    });

    it('after 5 wrong codes even the right one is refused until a new code is sent', async () => {
      for (let i = 0; i < 5; i++) await verify(ALICE.email, wrongCode()).expect(400);
      const res = await verify(ALICE.email, lastCode()).expect(400);
      expect(res.body).toMatchObject({ message: 'Code expired. Request a new one.' });
    });

    it('refuses an expired code (after 10 minutes)', async () => {
      const otp = otpOf(ALICE.email);
      if (otp) otp.expiresAt = new Date(Date.now() - 1);
      const res = await verify(ALICE.email, lastCode()).expect(400);
      expect(res.body).toMatchObject({ message: 'Code expired. Request a new one.' });
    });

    it('gives "Invalid code" for an unknown or already verified email', async () => {
      await verify('nobody@test.dev', '123456').expect(400);
      await verify(ALICE.email, lastCode()).expect(200);
      const again = await verify(ALICE.email, lastCode()).expect(400);
      expect(again.body).toMatchObject({ message: 'Invalid code' });
    });

    it('validates the body (400): the code is exactly 6 digits', async () => {
      await verify(ALICE.email, '12345').expect(400);
      await verify(ALICE.email, 'abcdef').expect(400);
      await verify('not-an-email', '123456').expect(400);
    });
  });

  describe('resend-code', () => {
    const resend = (email: string) => http().post('/auth/resend-code').send({ email }).expect(204);

    it('sends a new code that replaces the old one, at most once per 60 s', async () => {
      await signUp();
      const first = lastCode();
      await resend(ALICE.email);
      expect(sendCode).toHaveBeenCalledTimes(1); // too soon: nothing sent
      allowResend(ALICE.email);
      await resend(ALICE.email);
      expect(sendCode).toHaveBeenCalledTimes(2);
      expect(otpOf(ALICE.email)?.attempts).toBe(0);
      if (lastCode() !== first) await verify(ALICE.email, first).expect(400);
      await verify(ALICE.email, lastCode()).expect(200);
    });

    it('gives 204 for an unknown or verified email without sending anything', async () => {
      await resend('nobody@test.dev');
      await register();
      sendCode.mockClear();
      await resend(ALICE.email);
      expect(sendCode).not.toHaveBeenCalled();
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

  describe('login before the email is verified', () => {
    const BOB = { name: 'Bob', email: 'bob@test.dev', password: 'password123' };
    beforeEach(() => signUp(BOB));

    it('right password: 403 "Email not verified", no tokens, and a new code is emailed', async () => {
      allowResend(BOB.email);
      const res = await http().post('/auth/login').send({ email: BOB.email, password: BOB.password }).expect(403);
      expect(res.body).toMatchObject({ message: 'Email not verified' });
      expect(refreshCookieOf(res).line).toBe('');
      expect(sendCode).toHaveBeenCalledTimes(2);
      await verify(BOB.email, lastCode()).expect(200);
    });

    it('wrong password: the usual 401 and no email', async () => {
      await http().post('/auth/login').send({ email: BOB.email, password: 'wrong-password' }).expect(401);
      expect(sendCode).toHaveBeenCalledTimes(1);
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
