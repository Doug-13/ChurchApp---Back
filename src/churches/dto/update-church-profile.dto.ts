// update-church-profile.dto.ts
import { IsBoolean, IsEmail, IsOptional, IsString, IsUrl, ValidateNested } from "class-validator";
import { Type } from "class-transformer";

class ChurchAddressDto {
  @IsOptional() @IsString() street?: string;
  @IsOptional() @IsString() number?: string;
  @IsOptional() @IsString() district?: string;
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsString() stateUF?: string;
  @IsOptional() @IsString() zip?: string;
}

class ChurchSocialDto {
  @IsOptional() @IsString() instagram?: string;
  @IsOptional() @IsString() youtube?: string;
}

export class UpdateChurchProfileDto {
  @IsOptional() @IsString() logoUrl?: string;
  @IsOptional() @IsString() name?: string;

  @IsOptional() @IsString() cnpj?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsEmail() email?: string;

  // ✅ URL válida (exige http/https)
  @IsOptional()
  @IsUrl({ require_protocol: true }, { message: "site must be a URL address" })
  site?: string;

  @IsOptional() @IsString() about?: string;
  @IsOptional() @IsString() serviceTimes?: string;
  @IsOptional() @IsBoolean() acceptingMembers?: boolean;
  @IsOptional() @IsBoolean() isPublic?: boolean;
  @IsOptional() @IsBoolean() requiresApproval?: boolean;

  // ✅ AGORA aceita
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsString() state?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => ChurchAddressDto)
  address?: ChurchAddressDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => ChurchSocialDto)
  social?: ChurchSocialDto;
}
