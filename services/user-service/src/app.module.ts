import { randomUUID } from 'node:crypto';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { LoggerModule } from 'nestjs-pino';
import { AuthModule } from './auth/auth.module.js';
import { ObservabilityModule } from './observability/observability.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { TeamsModule } from './teams/teams.module.js';
import { UsersModule } from './users/user.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    // JSON logs; every line in a request carries its id (x-request-id from the gateway, or a new one).
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.LOG_LEVEL ?? 'info',
        genReqId: (req, res) => {
          const header = req.headers['x-request-id'];
          const id = typeof header === 'string' && header ? header : randomUUID();
          res.setHeader('x-request-id', id);
          return id;
        },
        // Never log secrets
        redact: [
          'req.headers.authorization',
          'req.headers.cookie',
          'req.headers["x-internal-api-key"]',
        ],
      },
    }),
    JwtModule.registerAsync({
      global: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({ secret: config.getOrThrow<string>('JWT_SECRET') }),
    }),
    PrismaModule,
    ObservabilityModule,
    AuthModule,
    UsersModule,
    TeamsModule,
  ],
})
export class AppModule {}
