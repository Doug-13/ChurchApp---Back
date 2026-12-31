import { PartialType } from '@nestjs/mapped-types';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

// Texto sem espaços nas pontas; vazio vira null, para limpar o campo.
const Clean = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() || null : value,
  );

export class CreatePersonDto {
  @Clean()
  @IsString({ message: 'Informe o nome.' })
  @MinLength(2, { message: 'Informe o nome.' })
  @MaxLength(120)
  fullName: string;

  @IsOptional()
  @Clean()
  @IsString()
  @MaxLength(40)
  phone?: string | null;

  @IsOptional()
  @Clean()
  @IsEmail({}, { message: 'Digite um e-mail válido.' })
  @MaxLength(160)
  email?: string | null;

  // AAAA-MM-DD
  @IsOptional()
  @Clean()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Data de nascimento inválida.' })
  birthday?: string | null;

  @IsOptional()
  @Clean()
  @IsString()
  @MaxLength(120)
  street?: string | null;

  @IsOptional()
  @Clean()
  @IsString()
  @MaxLength(20)
  number?: string | null;

  @IsOptional()
  @Clean()
  @IsString()
  @MaxLength(80)
  neighborhood?: string | null;

  @IsOptional()
  @Clean()
  @IsString()
  @MaxLength(80)
  city?: string | null;

  @IsOptional()
  @Clean()
  @IsString()
  @MaxLength(120)
  guardianName?: string | null;

  @IsOptional()
  @Clean()
  @IsString()
  @MaxLength(40)
  guardianPhone?: string | null;

  // A liderança declara que a pessoa (ou o responsável, se menor) concordou.
  @IsOptional()
  @IsBoolean()
  consent?: boolean;
}

export class UpdatePersonDto extends PartialType(CreatePersonDto) {}

export class LinkPersonDto {
  @IsString()
  @MinLength(1)
  userId: string;
}
