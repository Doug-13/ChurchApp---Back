import { IsString } from "class-validator";

export class AddCellMemberDto {
  @IsString()
  memberId: string;
}