import {
  IsBoolean,
  IsEmail,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";

class AddressDto {
  @IsOptional() @IsString() street?: string;
  @IsOptional() @IsString() number?: string;
  @IsOptional() @IsString() district?: string;
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsString() stateUF?: string;
  @IsOptional() @IsString() zip?: string;
}

class SocialDto {
  @IsOptional() @IsString() instagram?: string;
  @IsOptional() @IsString() youtube?: string;
}

export class CreateChurchDto {
  @IsString() @MaxLength(120)
  name: string;

  @IsString() @MaxLength(80)
  slug: string;

  // Perfil (opcional)
  @IsOptional() @IsString()
  logoUrl?: string;

  @IsOptional() @IsString()
  cnpj?: string;

  @IsOptional() @IsString()
  phone?: string;

  @IsOptional() @IsEmail()
  email?: string;

  @IsOptional() @IsUrl({ require_protocol: true })
  site?: string;

  @IsOptional() @IsString() @MaxLength(800)
  about?: string;

  @IsOptional() @IsString() @MaxLength(300)
  serviceTimes?: string;

  @IsOptional() @IsBoolean()
  acceptingMembers?: boolean;

  @IsOptional()
  @ValidateNested()
  @Type(() => AddressDto)
  address?: AddressDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => SocialDto)
  social?: SocialDto;

  // Campos do app (público/aprovação)
  @IsOptional() @IsString()
  city?: string;

  @IsOptional() @IsString()
  state?: string;

  @IsOptional() @IsBoolean()
  isPublic?: boolean;

  @IsOptional() @IsBoolean()
  requiresApproval?: boolean;
}
