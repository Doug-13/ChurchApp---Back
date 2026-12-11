import { IsBoolean, IsDateString, IsOptional, IsString, MaxLength } from 'class-validator';

export class SetAdFreeDto {
  @IsBoolean()
  adFree: boolean;

  /** Data de fim (ISO). Vazio = sem prazo. */
  @IsOptional()
  @IsDateString()
  until?: string | null;

  /** Ex.: "Pix dez/2026 – 12 meses". */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;
}
