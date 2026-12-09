import type { NextFunction, Request, Response } from 'express';
import { collectDefaultMetrics, Counter, Histogram, Registry } from 'prom-client';

/** One registry per process, served by GET /api/metrics (Prometheus scrapes it). */
export const registry = new Registry();
// CPU, memory, event loop lag, garbage collection... of this Node.js process.
collectDefaultMetrics({ register: registry });

const labelNames = ['method', 'route', 'status_code'] as const;

const requests = new Counter({
  name: 'http_requests_total',
  help: 'HTTP requests handled, by method, route pattern and status code',
  labelNames,
  registers: [registry],
});

const duration = new Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request duration in seconds, by method, route pattern and status code',
  labelNames,
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [registry],
});

/** Express middleware: counts and times every request when its response is sent. */
export function httpMetrics(req: Request, res: Response, next: NextFunction): void {
  const stopTimer = duration.startTimer();
  res.on('finish', () => {
    const route = routeOf(req);
    // Prometheus scrapes and Docker health checks would drown the real traffic.
    if (route.endsWith('/metrics') || route.endsWith('/health')) return;
    const labels = { method: req.method, route, status_code: String(res.statusCode) };
    requests.inc(labels);
    stopTimer(labels);
  });
  next();
}

/**
 * The route pattern ("/api/tasks/:id"), never the raw URL: one time series per route,
 * not one per task id. Requests that matched no route are grouped as "unmatched".
 */
function routeOf(req: Request): string {
  const route: unknown = req.route;
  const path = typeof route === 'object' && route !== null && 'path' in route ? route.path : undefined;
  return typeof path === 'string' ? `${req.baseUrl}${path}` : 'unmatched';
}
