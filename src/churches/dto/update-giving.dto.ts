// src/churches/dto/update-giving.dto.ts
import { Type } from "class-transformer";
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from "class-validator";
import { BANK_ACCOUNT_TYPES, PIX_KEY_TYPES } from "../giving";

export class GivingPixDto {
  @IsOptional() @IsString() @MaxLength(77)
  key?: string;

  @IsOptional() @IsIn(PIX_KEY_TYPES as unknown as string[])
  keyType?: string;

  @IsOptional() @IsString() @MaxLength(120)
  receiverName?: string;

  @IsOptional() @IsString() @MaxLength(60)
  city?: string;
}

export class GivingBankDto {
  @IsOptional() @IsString() @MaxLength(80)
  bankName?: string;

  @IsOptional() @IsString() @MaxLength(10)
  bankCode?: string;

  @IsOptional() @IsString() @MaxLength(20)
  agency?: string;

  @IsOptional() @IsString() @MaxLength(30)
  account?: string;

  @IsOptional() @IsIn(BANK_ACCOUNT_TYPES as unknown as string[])
  accountType?: string;

  @IsOptional() @IsString() @MaxLength(120)
  holderName?: string;

  @IsOptional() @IsString() @MaxLength(30)
  holderDocument?: string;
}

// Substitui toda a configuração de contribuição da igreja.
export class UpdateGivingDto {
  @IsOptional() @IsBoolean()
  enabled?: boolean;

  @IsOptional() @IsString() @MaxLength(600)
  message?: string;

  @IsOptional() @IsString() @MaxLength(300)
  verse?: string;

  @IsOptional() @ValidateNested() @Type(() => GivingPixDto)
  pix?: GivingPixDto | null;

  @IsOptional() @ValidateNested() @Type(() => GivingBankDto)
  bank?: GivingBankDto | null;

  @IsOptional() @IsString() @MaxLength(1000)
  otherInfo?: string;
}
