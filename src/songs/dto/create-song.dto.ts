import { IsArray, IsOptional, IsString, IsUrl, MaxLength, ValidateNested } from "class-validator";
import { Type } from "class-transformer";

export class SongLinkDto {
  @IsOptional() @IsString() @MaxLength(80) label?: string;
  @IsUrl({ require_protocol: true }) url: string;
}

export class CreateSongDto {
  @IsString() @MaxLength(160) title: string;
  @IsOptional() @IsString() @MaxLength(120) artist?: string;
  @IsOptional() @IsString() @MaxLength(20) defaultTone?: string;
  @IsOptional() @IsString() lyrics?: string;
  @IsOptional() @IsString() chordChart?: string;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => SongLinkDto)
  links?: SongLinkDto[];
}
