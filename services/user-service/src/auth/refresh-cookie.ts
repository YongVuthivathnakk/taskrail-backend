import type { Request, Response } from 'express';

/**
 * The refresh token lives in an httpOnly cookie: the browser stores and sends it, but page
 * JavaScript cannot read it (an XSS bug cannot steal the 7-day token). Path /api/auth means it is
 * only sent to the auth routes, never to the other services. The 15-minute access token is returned
 * in the response body and sent by the frontend as a Bearer header.
 */
export const REFRESH_COOKIE = 'taskrail_refresh';
const PATH = '/api/auth';

/** Secure (HTTPS only) when COOKIE_SECURE=true: set it on the deployed server. */
const secure = () => process.env.COOKIE_SECURE === 'true';

export function setRefreshCookie(res: Response, token: string, expires: Date): void {
  res.cookie(REFRESH_COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: secure(), path: PATH, expires });
}

export function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE, { httpOnly: true, sameSite: 'strict', secure: secure(), path: PATH });
}

/** Reads the cookie from the Cookie header (no cookie-parser dependency needed for one cookie). */
export function readRefreshCookie(req: Request): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name === REFRESH_COOKIE) return decodeURIComponent(value.join('='));
  }
  return undefined;
}
