import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, type JwtSignOptions } from '@nestjs/jwt';
import argon2 from 'argon2';
import type { TokenPayload } from '../common/auth-request.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { LoginDto, RegisterDto, ResendCodeDto, VerifyEmailDto } from './auth.dto.js';
import { EmailOtpService } from './email-otp.service.js';

export interface Tokens {
  accessToken: string;
  /** Goes into the httpOnly cookie (AuthController), never into a response body. */
  refreshToken: string;
  /** When the refresh token expires, so the cookie expires with it. */
  refreshExpiresAt: Date;
}
export interface AuthResult extends Tokens {
  user: { id: string; name: string; email: string };
}
/** Register does not sign in: the user first enters the code emailed to them. */
export interface RegisterResult {
  email: string;
  verificationRequired: true;
}

const INVALID_LOGIN = 'Invalid email or password';
export const EMAIL_NOT_VERIFIED = 'Email not verified';
const INVALID_CODE = 'Invalid code';
const EXPIRED_CODE = 'Code expired. Request a new one.';

/** Postgres unique violation, raised by Prisma as error code P2002. */
const isUniqueViolation = (err: unknown) =>
  typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2002';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly otp: EmailOtpService,
  ) {}

  /**
   * Creates the (unverified) user and their default team "My team" (OWNER) in one atomic nested write,
   * then emails a verification code. No tokens until POST /auth/verify-email.
   */
  async register(dto: RegisterDto): Promise<RegisterResult> {
    const passwordHash = await argon2.hash(dto.password);
    try {
      const user = await this.prisma.user.create({
        data: {
          name: dto.name,
          email: dto.email, // already lowercased by RegisterDto
          passwordHash,
          memberships: {
            create: { role: 'OWNER', team: { create: { name: 'My team', isDefault: true } } },
          },
        },
      });
      await this.otp.send(user);
      return { email: user.email, verificationRequired: true };
    } catch (err) {
      // The unique index on email catches duplicates, even two signups at the same moment.
      if (isUniqueViolation(err)) throw new ConflictException('Email already registered');
      throw err;
    }
  }

  async login(dto: LoginDto): Promise<AuthResult> {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    // Same message for an unknown email and a wrong password: never reveal which emails exist.
    if (!user || !(await argon2.verify(user.passwordHash, dto.password))) {
      throw new UnauthorizedException(INVALID_LOGIN);
    }
    // Right password but the email is not verified yet: send a code (unless one was just sent).
    if (!user.emailVerifiedAt) {
      await this.otp.send(user);
      throw new ForbiddenException(EMAIL_NOT_VERIFIED);
    }
    return { ...(await this.issueTokens(user.id)), user: { id: user.id, name: user.name, email: user.email } };
  }

  /** The right code verifies the email and signs the user in (same result as login). */
  async verifyEmail(dto: VerifyEmailDto): Promise<AuthResult> {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    // Unknown or already verified email: the same answer as a wrong code.
    if (!user || user.emailVerifiedAt) throw new BadRequestException(INVALID_CODE);
    const result = await this.otp.check(user.id, dto.code);
    if (result === 'expired') throw new BadRequestException(EXPIRED_CODE);
    if (result === 'invalid') throw new BadRequestException(INVALID_CODE);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
      await tx.emailOtp.delete({ where: { userId: user.id } });
    });
    return { ...(await this.issueTokens(user.id)), user: { id: user.id, name: user.name, email: user.email } };
  }

  /** Sends a new code to an unverified account. Says nothing about whether the email exists. */
  async resendCode(dto: ResendCodeDto): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (user && !user.emailVerifiedAt) await this.otp.send(user);
  }

  /** Swaps a valid refresh token for a new pair. An access token is refused here. */
  async refresh(refreshToken: string): Promise<Tokens> {
    let payload: TokenPayload;
    try {
      payload = await this.jwt.verifyAsync<TokenPayload>(refreshToken);
    } catch {
      throw new UnauthorizedException();
    }
    if (payload.typ !== 'refresh') throw new UnauthorizedException();
    // The user may have been deleted since the token was issued.
    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user) throw new UnauthorizedException();
    return this.issueTokens(user.id);
  }

  /** The JWT holds only the user id (`sub`) and its kind (`typ`); roles are looked up per request. */
  private async issueTokens(userId: string): Promise<Tokens> {
    const ttl = (key: string, fallback: string) =>
      this.config.get<string>(key, fallback) as JwtSignOptions['expiresIn'];
    const [accessToken, refreshToken] = await Promise.all([
      this.jwt.signAsync({ sub: userId, typ: 'access' } satisfies TokenPayload, {
        expiresIn: ttl('JWT_ACCESS_TTL', '15m'),
      }),
      this.jwt.signAsync({ sub: userId, typ: 'refresh' } satisfies TokenPayload, {
        expiresIn: ttl('JWT_REFRESH_TTL', '7d'),
      }),
    ]);
    const { exp } = this.jwt.decode<{ exp: number }>(refreshToken);
    return { accessToken, refreshToken, refreshExpiresAt: new Date(exp * 1000) };
  }
}
