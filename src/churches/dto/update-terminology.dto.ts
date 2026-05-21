// src/churches/dto/update-terminology.dto.ts
import { IsOptional, IsString, MaxLength } from "class-validator";

// Chaves permitidas — espelha exatamente o que o frontend envia
export class UpdateTerminologyDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  cell?: string;           // "Células" | "Grupos" | "GPs" …

  @IsOptional()
  @IsString()
  @MaxLength(64)
  cellMeeting?: string;    // "Reunião" | "Encontro" | "Culto" …

  @IsOptional()
  @IsString()
  @MaxLength(64)
  cellLeader?: string;     // "Líder" | "Anfitrião" | "Coordenador" …

  @IsOptional()
  @IsString()
  @MaxLength(64)
  ministry?: string;       // "Ministério" | "Departamento" | "Equipe" …

  @IsOptional()
  @IsString()
  @MaxLength(64)
  member?: string;         // "Membro" | "Congregado" | "Participante" …

  @IsOptional()
  @IsString()
  @MaxLength(64)
  news?: string;           // "Avisos" | "Informes" | "Comunicados" …

  @IsOptional()
  @IsString()
  @MaxLength(64)
  schedule?: string;       // "Escala" | "Serviço" | "Voluntariado" …

  @IsOptional()
  @IsString()
  @MaxLength(64)
  pastor?: string;         // "Pastor" | "Apóstolo" | "Bispo" …
}