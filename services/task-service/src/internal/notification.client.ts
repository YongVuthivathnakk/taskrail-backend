import { Injectable, Logger } from '@nestjs/common';

/** Best-effort calls to notification-service's internal endpoints (INTERNAL_API_KEY). */
@Injectable()
export class NotificationClient {
  private readonly logger = new Logger(NotificationClient.name);

  /** Never throws: a failure is logged and the caller carries on. */
  async removeTeamNotifications(teamId: string, requestId?: string): Promise<void> {
    const baseUrl = process.env.NOTIFICATION_SERVICE_URL ?? 'http://notification-service:3000';
    const path = `/api/internal/teams/${encodeURIComponent(teamId)}/notifications`;
    try {
      const res = await fetch(`${baseUrl}${path}`, {
        method: 'DELETE',
        headers: {
          'x-internal-api-key': process.env.INTERNAL_API_KEY ?? '',
          ...(requestId ? { 'x-request-id': requestId } : {}),
        },
        signal: AbortSignal.timeout(3_000),
      });
      if (!res.ok) throw new Error(`answered ${res.status}`);
    } catch (err) {
      this.logger.warn({
        msg: 'Could not remove team notifications (best effort)',
        teamId,
        requestId,
        err: err instanceof Error ? err.message : String(err),
      });
    }
  }
}
