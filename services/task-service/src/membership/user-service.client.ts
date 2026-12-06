import { Injectable, ServiceUnavailableException } from '@nestjs/common';

export type TeamRole = 'OWNER' | 'ADMIN' | 'MEMBER';

/** Asks user-service for a user's role in a team (internal endpoint, INTERNAL_API_KEY). */
@Injectable()
export class UserServiceClient {
  /** The role, or null when the user is not a member (or the team is deleted). */
  async getRole(teamId: string, userId: string): Promise<TeamRole | null> {
    const baseUrl = process.env.USER_SERVICE_URL ?? 'http://user-service:3000';
    const url = `${baseUrl}/api/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(userId)}`;
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { 'x-internal-api-key': process.env.INTERNAL_API_KEY ?? '' },
        signal: AbortSignal.timeout(3_000),
      });
    } catch {
      throw new ServiceUnavailableException('Could not check team membership');
    }
    if (res.status === 404) return null;
    if (!res.ok) throw new ServiceUnavailableException('Could not check team membership');
    const body = (await res.json()) as { role: TeamRole };
    return body.role;
  }
}
