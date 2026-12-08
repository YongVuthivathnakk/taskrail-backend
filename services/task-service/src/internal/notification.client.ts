import { Injectable, Logger } from '@nestjs/common';

export type TaskEventType = 'TASK_ASSIGNED' | 'TASK_COMPLETED';

/** One notification for one user, created by notification-service. */
export interface TaskEvent {
  userId: string;
  teamId: string;
  type: TaskEventType;
  message: string;
}

/** Best-effort calls to notification-service's internal endpoints (INTERNAL_API_KEY). */
@Injectable()
export class NotificationClient {
  private readonly logger = new Logger(NotificationClient.name);

  /** POST /api/internal/notifications. Never throws: a failure is logged and the task change stands. */
  async sendTaskEvent(event: TaskEvent, requestId?: string): Promise<void> {
    await this.call('POST', '/api/internal/notifications', requestId, event, {
      msg: 'Could not send task notification (best effort)',
      type: event.type,
      teamId: event.teamId,
    });
  }

  /** Never throws: a failure is logged and the caller carries on. */
  async removeTeamNotifications(teamId: string, requestId?: string): Promise<void> {
    await this.call('DELETE', `/api/internal/teams/${encodeURIComponent(teamId)}/notifications`, requestId, undefined, {
      msg: 'Could not remove team notifications (best effort)',
      teamId,
    });
  }

  private async call(
    method: 'POST' | 'DELETE',
    path: string,
    requestId: string | undefined,
    body: TaskEvent | undefined,
    logContext: Record<string, string>,
  ): Promise<void> {
    const baseUrl = process.env.NOTIFICATION_SERVICE_URL ?? 'http://notification-service:3000';
    try {
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          'x-internal-api-key': process.env.INTERNAL_API_KEY ?? '',
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...(requestId ? { 'x-request-id': requestId } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(3_000),
      });
      if (!res.ok) throw new Error(`answered ${res.status}`);
    } catch (err) {
      this.logger.warn({ ...logContext, requestId, err: err instanceof Error ? err.message : String(err) });
    }
  }
}
