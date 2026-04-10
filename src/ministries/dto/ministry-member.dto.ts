import { IsString, MinLength } from "class-validator";

export class MinistryMemberDto {
  @IsString()
  userId: string;

  // mantém o mesmo nome do front: role
  @IsString()
  @MinLength(1)
  role: string;
}