import {
  IsArray,
  IsBoolean,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";

class VisitorDto {
  @IsString()
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string | null;

  @IsOptional()
  @IsBoolean()
  present?: boolean;
}

export class CreateCellMeetingDto {
  @IsOptional()
  @IsString()
  notes?: string | null;

  @IsISO8601()
  meetingDate!: string; // ISO string

  @IsOptional()
  @IsString()
  @MaxLength(5)
  meetingTime?: string | null; // "20:00"

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  presentMemberIds?: string[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => VisitorDto)
  visitors?: VisitorDto[];
}
