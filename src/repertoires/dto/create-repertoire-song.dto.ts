import {
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";
import { RepertoireSongStatus } from "@prisma/client";
import { CreateRepertoireLinkDto } from "./create-repertoire-link.dto";

export class CreateRepertoireSongDto {
  @IsOptional()
  @IsString()
  songId?: string;
  @IsOptional()
  @IsInt()
  @Min(1)
  order?: number;

  @IsString()
  @MaxLength(160)
  title: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  artist?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  tone?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  leadMemberId?: string;

  @IsOptional()
  @IsEnum(RepertoireSongStatus)
  status?: RepertoireSongStatus;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateRepertoireLinkDto)
  links?: CreateRepertoireLinkDto[];
}
