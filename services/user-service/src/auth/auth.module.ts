import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { EmailOtpService } from './email-otp.service.js';
import { MailService } from './mail.service.js';

// PrismaModule, JwtModule and ConfigModule are global (app.module.ts).
@Module({
  controllers: [AuthController],
  providers: [AuthService, EmailOtpService, MailService],
})
export class AuthModule {}
