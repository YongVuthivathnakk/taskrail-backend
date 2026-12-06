import { Controller, Get, NotFoundException, Param, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { InternalApiKeyGuard } from '../common/internal-api-key.guard.js';
import { TeamsService } from './teams.service.js';

/** Used by other services (INTERNAL_API_KEY), e.g. task-service checking membership and role. */
@ApiExcludeController()
@Controller('teams')
@UseGuards(InternalApiKeyGuard)
export class InternalTeamsController {
  constructor(private readonly teams: TeamsService) {}

  @Get(':id/members/:userId')
  async membership(@Param('id') id: string, @Param('userId') userId: string) {
    const membership = await this.teams.findMembership(id, userId);
    if (!membership) throw new NotFoundException('Not a member of this team');
    return membership;
  }
}
