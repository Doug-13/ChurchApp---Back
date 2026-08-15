// src/news/dto/create-news.dto.ts

import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";

export enum NewsType {
  GENERAL = "GENERAL",
  URGENT = "URGENT",
  IMPORTANT = "IMPORTANT",
  WARNING = "WARNING",
  INFO = "INFO",

  EVENT = "EVENT",
  SOCIAL_ACTION = "SOCIAL_ACTION",
  MEETING = "MEETING",
  LEADERSHIP = "LEADERSHIP",
  PRAYER = "PRAYER",
  WORSHIP = "WORSHIP",
  SCALE = "SCALE",
  TRAINING = "TRAINING",
  CHILDREN = "CHILDREN",
  YOUTH = "YOUTH",
  WOMEN = "WOMEN",
  MEN = "MEN",
  FINANCE = "FINANCE",
  VOLUNTEERS = "VOLUNTEERS",
}

export class CreateNewsDto {
  @IsString()
  @IsNotEmpty()
  churchId!: string;

  @IsString()
  @IsNotEmpty()
  @MinLength(3)
  @MaxLength(120)
  title!: string;

  @IsString()
  @IsNotEmpty()
  @MinLength(3)
  content!: string;

  @IsEnum(NewsType)
  type!: NewsType;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsString()
  coverUrl?: string | null;

  @IsOptional()
  @IsString()
  targetDepartmentId?: string | null;

  @IsOptional()
  @IsString()
  targetDepartmentName?: string | null;

  @IsOptional()
  @IsDateString()
  expiresAt?: string | null;

  @IsOptional()
  @IsString()
  repertoireId?: string | null;
}
