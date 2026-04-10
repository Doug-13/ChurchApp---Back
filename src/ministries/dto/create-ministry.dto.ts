import { Type } from "class-transformer";
import {
  IsArray,
  IsOptional,
  IsString,
  MinLength,
  ValidateNested,
} from "class-validator";
import { MinistryMemberDto } from "./ministry-member.dto";

export class CreateMinistryDto {
  @IsString()
  @MinLength(1)
  name: string;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsString()
  @MinLength(3)
  color: string; // "#RRGGBB"

  @IsOptional()
  @IsString()
  icon?: string | null;

  // tipo (template ou custom)
  @IsOptional()
  @IsString()
  templateKey?: string | null; // ex: "louvor"

  @IsOptional()
  @IsString()
  customTypeLabel?: string | null; // ex: "Casais"

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => MinistryMemberDto)
  members?: MinistryMemberDto[];
}