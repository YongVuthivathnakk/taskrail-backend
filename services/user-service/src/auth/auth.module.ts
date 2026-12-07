import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';

// PrismaModule, JwtModule and ConfigModule are global (app.module.ts).
@Module({
  controllers: [AuthController],
  providers: [AuthService],
})
export class AuthModule {}
