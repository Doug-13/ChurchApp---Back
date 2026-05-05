// src/notifications/dto/create-notification.dto.ts
// (uso interno — chamado de outros services, não exposto via HTTP diretamente)

import { NotificationType } from "@prisma/client";
import {
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
} from "class-validator";


export class CreateNotificationDto {
  @IsString()
  userId!: string;

  @IsOptional()
  @IsString()
  churchId?: string;

  @IsEnum(NotificationType)
  type!: NotificationType;

  @IsString()
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  body?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  iconKey?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  color?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  refType?: string; // "news" | "event" | "cell_meeting" | "schedule"

  @IsOptional()
  @IsString()
  @MaxLength(40)
  refId?: string;
}