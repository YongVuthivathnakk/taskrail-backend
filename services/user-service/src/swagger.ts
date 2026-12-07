import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

interface SwaggerInfo {
  /** Service name shown as the page title, e.g. "user-service". */
  service: string;
  description: string;
  /** Last part of the docs URL: /api/docs/<slug> (the gateway routes it to this service). */
  slug: string;
}

/**
 * Swagger UI at /api/docs/<slug> and the OpenAPI JSON at /api/docs/<slug>/json.
 * "Authorize" takes an access token (from POST /api/auth/login) and is kept across reloads.
 */
export function setupSwagger(app: INestApplication, { service, description, slug }: SwaggerInfo): void {
  const config = new DocumentBuilder()
    .setTitle(`TaskRail ${service}`)
    .setDescription(description)
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const path = `api/docs/${slug}`;
  SwaggerModule.setup(path, app, () => SwaggerModule.createDocument(app, config), {
    jsonDocumentUrl: `${path}/json`,
    customSiteTitle: `TaskRail ${service} API`,
    swaggerOptions: { persistAuthorization: true },
  });
}
