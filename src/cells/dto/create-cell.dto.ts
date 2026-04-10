import { IsArray, IsOptional, IsString, IsUrl, MaxLength, MinLength } from "class-validator";

export class CreateCellDto {
  @IsString()
  churchId!: string;

  @IsString()
  @MinLength(2)
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  meetingDay?: string;

  @IsOptional()
  @IsString()
  meetingTime?: string;

  // campos
  @IsOptional()
  @IsString()
  @MaxLength(40)
  type?: string | null;

  @IsOptional()
  @IsString()
  city?: string | null;

  @IsOptional()
  @IsString()
  neighborhood?: string | null;

  @IsOptional()
  @IsString()
  street?: string | null;

  @IsOptional()
  @IsString()
  number?: string | null;

  @IsOptional()
  @IsString()
  complement?: string | null;

  @IsOptional()
  @IsString()
  reference?: string | null;

  // ✅ liderança (PADRÃO: User.id)
  @IsOptional()
  @IsString()
  leaderUserId?: string | null;

  @IsOptional()
  @IsString()
  viceLeaderUserId?: string | null;

  // ✅ template
  @IsOptional()
  @IsString()
  @IsUrl({ require_protocol: true })
  photoUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  templateColor?: string | null;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @IsUrl({ require_protocol: true }, { each: true })
  galleryUrls?: string[] | null;
}
