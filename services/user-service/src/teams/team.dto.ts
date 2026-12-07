import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';

/** Roles that can be given out. OWNER only moves through POST /teams/:id/transfer. */
export const ASSIGNABLE_ROLES = ['ADMIN', 'MEMBER'] as const;
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class TeamNameDto {
  @ApiProperty({ example: 'DevOps Class' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name: string;
}

export class AddMemberDto {
  @ApiProperty({ example: 'teammate@example.com' })
  @Transform(trim)
  @IsEmail()
  email: string;

  @ApiProperty({ enum: ASSIGNABLE_ROLES })
  @IsIn(ASSIGNABLE_ROLES)
  role: AssignableRole;
}

export class ChangeRoleDto {
  @ApiProperty({ enum: ASSIGNABLE_ROLES })
  @IsIn(ASSIGNABLE_ROLES)
  role: AssignableRole;
}

export class TransferOwnershipDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  newOwnerId: string;
}

export class DeleteTeamDto {
  @ApiProperty({ description: 'Must equal the team name exactly' })
  @IsString()
  confirmName: string;
}
