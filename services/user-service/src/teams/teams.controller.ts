import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { TeamRole } from '@prisma/client';
import { type AuthRequest, requestIdOf } from '../common/auth-request.js';
import { CurrentUser } from '../common/current-user.decorator.js';
import { JwtAuthGuard } from '../common/jwt-auth.guard.js';
import {
  AddMemberDto,
  ChangeRoleDto,
  DeleteTeamDto,
  TeamNameDto,
  TransferOwnershipDto,
} from './team.dto.js';
import { Membership, TeamRoles } from './team-roles.decorator.js';
import { TeamRolesGuard } from './team-roles.guard.js';
import { TeamsService } from './teams.service.js';

@ApiTags('teams')
@ApiBearerAuth()
@Controller('teams')
@UseGuards(JwtAuthGuard, TeamRolesGuard) // TeamRolesGuard checks the caller's role for :id on every call
export class TeamsController {
  constructor(private readonly teams: TeamsService) {}

  @Get()
  list(@CurrentUser() userId: string) {
    return this.teams.listTeams(userId);
  }

  @Post()
  create(@CurrentUser() userId: string, @Body() dto: TeamNameDto) {
    return this.teams.createTeam(userId, dto.name);
  }

  @Patch(':id')
  @TeamRoles('OWNER', 'ADMIN')
  rename(@Param('id') id: string, @Body() dto: TeamNameDto, @Membership() me: { role: TeamRole }) {
    return this.teams.renameTeam(id, dto.name, me.role);
  }

  @Get(':id/members')
  members(@Param('id') id: string) {
    return this.teams.listMembers(id);
  }

  @Post(':id/members')
  @TeamRoles('OWNER', 'ADMIN')
  addMember(@Param('id') id: string, @Body() dto: AddMemberDto) {
    return this.teams.addMember(id, dto.email, dto.role);
  }

  @Patch(':id/members/:userId')
  @TeamRoles('OWNER')
  changeRole(@Param('id') id: string, @Param('userId') userId: string, @Body() dto: ChangeRoleDto) {
    return this.teams.changeRole(id, userId, dto.role);
  }

  /** Remove a member (ADMIN/OWNER) or leave the team (yourself). Rules are in TeamsService. */
  @Delete(':id/members/:userId')
  @HttpCode(204)
  removeMember(
    @Param('id') id: string,
    @Param('userId') userId: string,
    @CurrentUser() callerId: string,
    @Membership() me: { role: TeamRole },
    @Req() req: AuthRequest,
  ) {
    return this.teams.removeMember(id, { id: callerId, role: me.role }, userId, requestIdOf(req));
  }

  @Post(':id/transfer')
  @HttpCode(204)
  @TeamRoles('OWNER')
  transfer(@Param('id') id: string, @CurrentUser() userId: string, @Body() dto: TransferOwnershipDto) {
    return this.teams.transferOwnership(id, userId, dto.newOwnerId);
  }

  @Delete(':id')
  @HttpCode(204)
  @TeamRoles('OWNER')
  remove(@Param('id') id: string, @Body() dto: DeleteTeamDto, @Req() req: AuthRequest) {
    return this.teams.deleteTeam(id, dto.confirmName, requestIdOf(req));
  }
}
