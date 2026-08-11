import { IsOptional, IsString, MaxLength } from "class-validator";

export class CreateRepertoireLinkDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  label?: string;

  @IsString()
  url: string;
}