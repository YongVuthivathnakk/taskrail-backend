import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { type AuthRequest, requestIdOf } from '../common/auth-request.js';
import { CurrentUser } from '../common/current-user.decorator.js';
import { JwtAuthGuard } from '../common/jwt-auth.guard.js';
import { CreateTaskDto, ProjectQueryDto, UpdateTaskDto } from './task.dto.js';
import { TasksService } from './tasks.service.js';

@ApiTags('tasks')
@ApiBearerAuth()
@Controller('tasks')
@UseGuards(JwtAuthGuard)
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  /** GET /tasks?projectId= : the project's tasks, by position. */
  @Get()
  list(@CurrentUser() userId: string, @Query() query: ProjectQueryDto) {
    return this.tasks.list(query.projectId, userId);
  }

  @Post()
  create(@CurrentUser() userId: string, @Body() dto: CreateTaskDto, @Req() req: AuthRequest) {
    return this.tasks.create(userId, dto, requestIdOf(req));
  }

  @Patch(':id')
  update(
    @CurrentUser() userId: string,
    @Param('id') id: string,
    @Body() dto: UpdateTaskDto,
    @Req() req: AuthRequest,
  ) {
    return this.tasks.update(userId, id, dto, requestIdOf(req));
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() userId: string, @Param('id') id: string) {
    return this.tasks.remove(userId, id);
  }
}
