import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';

export const TASK_STATUSES = ['TODO', 'IN_PROGRESS', 'DONE'] as const;
export const TASK_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** Optional, but never null (title, status, priority, position cannot be cleared). */
const IfPresent = () => ValidateIf((_o, value) => value !== undefined);

/** Fields a client can set on a task. Nullable ones (description, dueDate, assigneeId) accept null to clear. */
export class TaskFieldsDto {
  @ApiProperty({ example: 'Set up CI pipeline' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @ApiPropertyOptional({ nullable: true, example: 'Lint, test, build images' })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  @ApiPropertyOptional({ enum: TASK_STATUSES, default: 'TODO' })
  @IfPresent()
  @IsIn(TASK_STATUSES)
  status?: TaskStatus;

  @ApiPropertyOptional({ enum: TASK_PRIORITIES, default: 'MEDIUM' })
  @IfPresent()
  @IsIn(TASK_PRIORITIES)
  priority?: TaskPriority;

  @ApiPropertyOptional({ description: 'Order inside the column (ascending). Omit to go to the bottom.' })
  @IfPresent()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  position?: number;

  @ApiPropertyOptional({ nullable: true, example: '2026-12-10T00:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  dueDate?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'Must be a member of the project team' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  assigneeId?: string | null;
}

export class CreateTaskDto extends TaskFieldsDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  projectId: string;
}

/**
 * PATCH /tasks/:id: any subset of the fields. Drag and drop sends { status, position }.
 * Not PartialType: that adds @IsOptional, which would also let `title: null` through.
 */
export class UpdateTaskDto extends OmitType(TaskFieldsDto, ['title'] as const) {
  @ApiPropertyOptional({ example: 'Set up CI pipeline' })
  @IfPresent()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title?: string;
}

export class ProjectQueryDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  projectId: string;
}
