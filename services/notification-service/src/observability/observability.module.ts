import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { httpMetrics } from './metrics.js';
import { ObservabilityController } from './observability.controller.js';

/** /api/health and /api/metrics, plus request metrics for every route. Same file in every service. */
@Module({
  imports: [TerminusModule],
  controllers: [ObservabilityController],
})
export class ObservabilityModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(httpMetrics).forRoutes('*');
  }
}
