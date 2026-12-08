import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, type JwtSignOptions } from '@nestjs/jwt';
import argon2 from 'argon2';
import type { TokenPayload } from '../common/auth-request.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { LoginDto, RegisterDto } from './auth.dto.js';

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

const INVALID_LOGIN = 'Invalid email or password';

/** Postgres unique violation, raised by Prisma as error code P2002. */
const isUniqueViolation = (err: unknown) =>
  typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2002';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  /** Creates the user and their default team "My team" (OWNER) in one atomic nested write. */
  async register(dto: RegisterDto): Promise<AuthResult> {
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
      return { ...(await this.issueTokens(user.id)), user: { id: user.id, name: user.name, email: user.email } };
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
    return { ...(await this.issueTokens(user.id)), user: { id: user.id, name: user.name, email: user.email } };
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
