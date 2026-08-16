import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";

export enum VisitorFollowUpStatusDto {
  NOT_REQUESTED = "NOT_REQUESTED",
  PENDING = "PENDING",
  IN_CONTACT = "IN_CONTACT",
  COMPLETED = "COMPLETED",
  NO_INTEREST = "NO_INTEREST",
}

export class EventVisitorDto {
  @IsString()
  @MaxLength(120)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(160)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  neighborhood?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  howKnewChurch?: string;

  @IsOptional()
  @IsBoolean()
  firstVisit?: boolean;

  @IsOptional()
  @IsBoolean()
  wantsContact?: boolean;

  @IsOptional()
  @IsEnum(VisitorFollowUpStatusDto)
  followUpStatus?: VisitorFollowUpStatusDto;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class UpsertEventStatisticsDto {
  @IsInt()
  @Min(0)
  @Max(1000000)
  membersCount: number;

  @IsInt()
  @Min(0)
  @Max(1000000)
  visitorsCount: number;

  @IsInt()
  @Min(0)
  @Max(1000000)
  childrenCount: number;

  @IsInt()
  @Min(0)
  @Max(1000000)
  decisionsCount: number;

  @IsInt()
  @Min(0)
  @Max(1000000)
  followUpCount: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => EventVisitorDto)
  visitors?: EventVisitorDto[];
}
