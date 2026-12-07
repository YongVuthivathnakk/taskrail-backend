import { Module } from '@nestjs/common';
import { InternalController } from './internal.controller.js';
import { NotificationClient } from './notification.client.js';

@Module({ controllers: [InternalController], providers: [NotificationClient] })
export class InternalModule {}
