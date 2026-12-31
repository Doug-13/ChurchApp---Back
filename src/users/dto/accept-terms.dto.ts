import { IsNotEmpty, IsString, MaxLength } from "class-validator";

export class AcceptTermsDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  version: string;
}
