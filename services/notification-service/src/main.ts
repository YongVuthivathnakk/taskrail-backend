import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { setupSwagger } from './swagger.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  // The gateway forwards /api/... unchanged.
  app.setGlobalPrefix('api');
  // The browser app runs on another origin (localhost:3000 in dev). Comma-separated list in CORS_ORIGIN.
  app.enableCors({ origin: (process.env.CORS_ORIGIN ?? 'http://localhost:3000').split(',') });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  setupSwagger(app, {
    service: 'notification-service',
    description: "The signed-in user's notifications (task assigned, task completed). Created by task-service events.",
    slug: 'notifications',
  });
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
