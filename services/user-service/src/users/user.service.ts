import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { TeamsService, type TeamView } from '../teams/teams.service.js';

/** What GET /users/me returns. Never includes passwordHash. */
export interface MeView {
  id: string;
  name: string;
  email: string;
  teams: TeamView[];
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly teams: TeamsService,
  ) {}

  /** The signed-in user and their teams (with their role in each). */
  async me(userId: string): Promise<MeView> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    // A valid token for a user that no longer exists: treat it as signed out.
    if (!user) throw new UnauthorizedException();
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      teams: await this.teams.listTeams(user.id),
    };
  }
}
