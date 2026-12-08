import { Controller, Get, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { HealthCheck, HealthCheckService, HealthIndicatorService } from '@nestjs/terminus';
import type { Response } from 'express';
import { PrismaService } from '../prisma/prisma.service.js';
import { registry } from './metrics.js';

/**
 * Operations endpoints, read inside the Docker network (Docker health checks, Prometheus).
 * The gateway does not route them, so they are not public.
 */
@ApiExcludeController()
@Controller()
export class ObservabilityController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly indicators: HealthIndicatorService,
    private readonly prisma: PrismaService,
  ) {}

  /** GET /api/health: 200 { status: "ok" } when the database answers within 1 s, else 503. */
  @Get('health')
  @HealthCheck()
  check() {
    return this.health.check([
      () =>
        this.indicators
          .check('database')
          .attempt(() => this.prisma.$queryRaw`SELECT 1`)
          .withTimeout(1000),
    ]);
  }

  /** GET /api/metrics: Prometheus text format. */
  @Get('metrics')
  async metrics(@Res() res: Response): Promise<void> {
    res.type(registry.contentType).send(await registry.metrics());
  }
}
