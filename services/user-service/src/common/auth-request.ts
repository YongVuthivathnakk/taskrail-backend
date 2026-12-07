import type { Request } from 'express';
import type { TeamRole } from '@prisma/client';

export interface AuthUser {
  id: string;
}

/** What our JWTs carry: the user id and the token kind. No roles (they are looked up per request). */
export interface TokenPayload {
  sub: string;
  typ: 'access' | 'refresh';
}

/** The request after JwtAuthGuard (user) and TeamRolesGuard (membership) have run. */
export interface AuthRequest extends Request {
  user?: AuthUser;
  membership?: { role: TeamRole };
}

/** Request id set by pino-http (from x-request-id or a new UUID), for logs and downstream calls. */
export function requestIdOf(req: Request): string | undefined {
  const id: unknown = 'id' in req ? req.id : undefined;
  return typeof id === 'string' || typeof id === 'number' ? String(id) : undefined;
}
