// src/users/dto/update-permissions.dto.ts
import { IsEnum, IsObject, IsOptional } from "class-validator";

export enum MemberRole {
  OWNER  = "OWNER",
  ADMIN  = "ADMIN",
  LEADER = "LEADER",
  MEMBER = "MEMBER",
}

export class UpdatePermissionsDto {
  @IsEnum(MemberRole)
  role: MemberRole;

  @IsOptional()
  @IsObject()
  extraPermissions?: Record<string, boolean>;
}