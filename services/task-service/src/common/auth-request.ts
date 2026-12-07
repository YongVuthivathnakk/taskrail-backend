import type { Request } from 'express';

export interface AuthUser {
  id: string;
}

/** What our JWTs carry (issued by user-service): the user id and the token kind. No roles. */
export interface TokenPayload {
  sub: string;
  typ: 'access' | 'refresh';
}

/** The request after JwtAuthGuard has run. */
export interface AuthRequest extends Request {
  user?: AuthUser;
}

/** Request id set by pino-http (from x-request-id or a new UUID), for logs and downstream calls. */
export function requestIdOf(req: Request): string | undefined {
  const id: unknown = 'id' in req ? req.id : undefined;
  return typeof id === 'string' || typeof id === 'number' ? String(id) : undefined;
}
