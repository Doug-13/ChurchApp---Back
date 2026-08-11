import { PartialType } from "@nestjs/mapped-types";
import { CreateRepertoireSongDto } from "./create-repertoire-song.dto";

export class UpdateRepertoireSongDto extends PartialType(
  CreateRepertoireSongDto,
) {}