import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";
import {
  RepertoireStatus,
  RepertoireVisibility,
} from "@prisma/client";
import { CreateRepertoireSongDto } from "./create-repertoire-song.dto";

export class CreateRepertoireDto {
  @IsString()
  @MaxLength(160)
  title: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsEnum(RepertoireStatus)
  status?: RepertoireStatus;

  @IsOptional()
  @IsEnum(RepertoireVisibility)
  visibility?: RepertoireVisibility;

  @IsOptional()
  @IsString()
  ministryId?: string;

  @IsOptional()
  @IsString()
  eventId?: string;

  @IsOptional()
  @IsString()
  scheduleId?: string;

  @IsOptional()
  @IsBoolean()
  allowAssignedMembers?: boolean;

  @IsOptional()
  @IsBoolean()
  showInEventDetails?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  ministryVisibilityIds?: string[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateRepertoireSongDto)
  songs?: CreateRepertoireSongDto[];
}
