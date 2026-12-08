import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule, ObserveInstrument } from './app.module.js';
import { setupSwagger } from './swagger.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));
  // The gateway forwards /api/... unchanged.
  app.setGlobalPrefix('api');
  // The browser app runs on another origin (localhost:3000 in dev). Comma-separated list in CORS_ORIGIN.
  // credentials: the browser may send and store the refresh cookie on /api/auth calls.
  app.enableCors({ origin: (process.env.CORS_ORIGIN ?? 'http://localhost:3000').split(','), credentials: true });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  setupSwagger(app, {
    service: 'user-service',
    description: 'Users, auth (register, login, refresh; issues JWTs), teams and roles.',
    slug: 'users',
  });
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
