import { timingSafeEqual } from 'node:crypto';
import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';

/** Service-to-service calls send the shared INTERNAL_API_KEY in the x-internal-api-key header. */
@Injectable()
export class InternalApiKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const expected = process.env.INTERNAL_API_KEY;
    const given = context.switchToHttp().getRequest<Request>().headers['x-internal-api-key'];
    if (!expected || typeof given !== 'string' || !sameSecret(given, expected)) {
      throw new UnauthorizedException();
    }
    return true;
  }
}

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
