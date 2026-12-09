import { createParamDecorator, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import type { AuthRequest } from './auth-request.js';

/** The caller's user id (from the verified JWT). */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): string => {
  const user = ctx.switchToHttp().getRequest<AuthRequest>().user;
  if (!user) throw new UnauthorizedException();
  return user.id;
});
