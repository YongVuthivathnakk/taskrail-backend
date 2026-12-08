import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';

export const NOTIFICATION_TYPES = ['TASK_ASSIGNED', 'TASK_COMPLETED'] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** Body of POST /api/internal/notifications (sent by task-service). */
export class CreateNotificationDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  userId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  teamId!: string;

  @ApiProperty({ enum: NOTIFICATION_TYPES })
  @IsIn(NOTIFICATION_TYPES)
  type!: NotificationType;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  message!: string;
}
