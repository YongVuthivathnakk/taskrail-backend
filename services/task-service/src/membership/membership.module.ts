import { Global, Module } from '@nestjs/common';
import { MembershipService } from './membership.service.js';
import { UserServiceClient } from './user-service.client.js';

@Global()
@Module({
  providers: [MembershipService, UserServiceClient],
  exports: [MembershipService],
})
export class MembershipModule {}
