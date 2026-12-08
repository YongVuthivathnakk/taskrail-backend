// Boots the whole AppModule (as main.ts does, with the /api prefix) with only the database faked,
// and checks the operations endpoints that Docker and Prometheus use.
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('notification-service (e2e)', () => {
  let app: INestApplication<App>;
  const db = { $queryRaw: vi.fn() };

  beforeEach(async () => {
    db.$queryRaw.mockReset().mockResolvedValue([{ '?column?': 1 }]);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(db)
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterEach(() => app.close());

  const http = () => request(app.getHttpServer());

  it('GET /api/health is 200 when the database answers', async () => {
    const res = await http().get('/api/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', info: { database: { status: 'up' } } });
  });

  it('GET /api/health is 503 when the database is down', async () => {
    db.$queryRaw.mockRejectedValue(new Error('connection refused'));
    const res = await http().get('/api/health').expect(503);
    expect(res.body).toMatchObject({ status: 'error', error: { database: { status: 'down' } } });
  });

  it('GET /api/metrics counts requests by route pattern, not by raw URL', async () => {
    await http().patch('/api/notifications/some-id/read').expect(401); // no token
    const res = await http().get('/api/metrics').expect(200);
    expect(res.headers['content-type']).toContain('text/plain');
    expect(res.text).toContain('process_cpu_user_seconds_total');
    expect(res.text).toMatch(
      /http_requests_total\{method="PATCH",route="\/api\/notifications\/:id\/read",status_code="401"\} 1/,
    );
    expect(res.text).not.toContain('some-id');
    expect(res.text).not.toMatch(/route="\/api\/(health|metrics)"/);
  });
});
