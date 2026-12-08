import { Body, Controller, HttpCode, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { LoginDto, RegisterDto } from './auth.dto.js';
import { AuthService, type Tokens } from './auth.service.js';
import { REFRESH_COOKIE, clearRefreshCookie, readRefreshCookie, setRefreshCookie } from './refresh-cookie.js';

/**
 * Public routes (no JwtAuthGuard): they are how a client gets its tokens.
 * The refresh token is only ever sent as an httpOnly cookie (refresh-cookie.ts); the bodies carry
 * the short-lived access token.
 */
@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** POST /api/auth/register: 201 { accessToken, user } + refresh cookie; 409 if the email is taken. */
  @Post('register')
  async register(@Body() dto: RegisterDto, @Res({ passthrough: true }) res: Response) {
    return this.withCookie(res, await this.auth.register(dto));
  }

  /** POST /api/auth/login: 200 { accessToken, user } + refresh cookie; 401 "Invalid email or password". */
  @Post('login')
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    return this.withCookie(res, await this.auth.login(dto));
  }

  /** POST /api/auth/refresh: reads the cookie; 200 { accessToken } + a new cookie, or 401 (cookie cleared). */
  @Post('refresh')
  @HttpCode(200)
  @ApiCookieAuth(REFRESH_COOKIE)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = readRefreshCookie(req);
    if (!token) throw new UnauthorizedException();
    try {
      return this.withCookie(res, await this.auth.refresh(token));
    } catch (err) {
      clearRefreshCookie(res); // expired or invalid: drop it so the browser stops sending it
      throw err;
    }
  }

  /** POST /api/auth/logout: 204, clears the cookie. (Stateless JWTs: nothing to delete on the server.) */
  @Post('logout')
  @HttpCode(204)
  logout(@Res({ passthrough: true }) res: Response): void {
    clearRefreshCookie(res);
  }

  /** Puts the refresh token in the cookie and returns the rest of the result as the body. */
  private withCookie<T extends Tokens>(res: Response, result: T): Omit<T, 'refreshToken' | 'refreshExpiresAt'> {
    const { refreshToken, refreshExpiresAt, ...body } = result;
    setRefreshCookie(res, refreshToken, refreshExpiresAt);
    return body;
  }
}
