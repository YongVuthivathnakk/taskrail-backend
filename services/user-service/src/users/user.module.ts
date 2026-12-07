import { Module } from '@nestjs/common';
import { TeamsModule } from '../teams/teams.module.js';
import { UsersService } from './user.service.js';
import { UsersController } from './users.controller.js';

// PrismaModule and JwtModule are global (app.module.ts), so they are not imported here.
@Module({
  imports: [TeamsModule],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
