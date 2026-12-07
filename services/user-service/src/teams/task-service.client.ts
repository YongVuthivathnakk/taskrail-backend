import { Injectable } from '@nestjs/common';

/** Calls task-service's internal endpoints, authenticated with the shared INTERNAL_API_KEY. */
@Injectable()
export class TaskServiceClient {
  /** Deletes all projects (and their tasks) of a deleted team. */
  deleteTeamProjects(teamId: string, requestId?: string): Promise<void> {
    return this.call('DELETE', `/api/internal/teams/${encodeURIComponent(teamId)}/projects`, requestId);
  }

  /** Clears a removed member's assignments on the team's tasks. */
  unassignMember(teamId: string, userId: string, requestId?: string): Promise<void> {
    const path = `/api/internal/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(userId)}/unassign`;
    return this.call('POST', path, requestId);
  }

  private async call(method: string, path: string, requestId?: string): Promise<void> {
    const baseUrl = process.env.TASK_SERVICE_URL ?? 'http://task-service:3000';
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'x-internal-api-key': process.env.INTERNAL_API_KEY ?? '',
        ...(requestId ? { 'x-request-id': requestId } : {}),
      },
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) throw new Error(`task-service ${method} ${path} answered ${res.status}`);
  }
}
