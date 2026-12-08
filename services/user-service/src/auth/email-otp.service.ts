import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service.js';
import { MailService } from './mail.service.js';

export const CODE_TTL_MS = 10 * 60_000;
export const RESEND_AFTER_MS = 60_000;
export const MAX_ATTEMPTS = 5;

export type CodeCheck = 'ok' | 'invalid' | 'expired';

/**
 * 6-digit email verification codes. One code per user; a new one replaces the old.
 * Only an HMAC of the code is stored (keyed with JWT_SECRET), so a database leak does not reveal codes.
 */
@Injectable()
export class EmailOtpService {
  private readonly key: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    config: ConfigService,
  ) {
    this.key = config.getOrThrow<string>('JWT_SECRET');
  }

  /** Creates and emails a new code. Does nothing (false) if the last one was sent less than 60 s ago. */
  async send(user: { id: string; email: string; name: string }): Promise<boolean> {
    const current = await this.prisma.emailOtp.findUnique({ where: { userId: user.id } });
    if (current && Date.now() - current.sentAt.getTime() < RESEND_AFTER_MS) return false;

    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const now = new Date();
    const fields = { codeHash: this.hash(code), expiresAt: new Date(now.getTime() + CODE_TTL_MS), attempts: 0, sentAt: now };
    await this.prisma.emailOtp.upsert({
      where: { userId: user.id },
      create: { userId: user.id, ...fields },
      update: fields,
    });
    await this.mail.sendVerificationCode(user.email, user.name, code);
    return true;
  }

  /** Checks a code. A wrong one counts as an attempt; after 5, or 10 minutes, the code is "expired". */
  async check(userId: string, code: string): Promise<CodeCheck> {
    const otp = await this.prisma.emailOtp.findUnique({ where: { userId } });
    if (!otp || otp.expiresAt.getTime() <= Date.now() || otp.attempts >= MAX_ATTEMPTS) return 'expired';
    if (!this.matches(code, otp.codeHash)) {
      await this.prisma.emailOtp.update({ where: { userId }, data: { attempts: { increment: 1 } } });
      return 'invalid';
    }
    return 'ok';
  }

  private hash(code: string): string {
    return createHmac('sha256', this.key).update(code).digest('hex');
  }

  private matches(code: string, storedHash: string): boolean {
    const given = Buffer.from(this.hash(code));
    const stored = Buffer.from(storedHash);
    return given.length === stored.length && timingSafeEqual(given, stored);
  }
}
