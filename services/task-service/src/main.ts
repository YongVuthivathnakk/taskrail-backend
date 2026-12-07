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
  app.enableCors({ origin: (process.env.CORS_ORIGIN ?? 'http://localhost:3000').split(',') });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  setupSwagger(app, {
    service: 'task-service',
    description: "Projects and tasks. Every call checks the caller's team role with user-service.",
    slug: 'tasks',
  });
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
