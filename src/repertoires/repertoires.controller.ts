import {
  Body,
  Controller,
  Delete,
  Get,
  Logger,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "../auth/auth.guard";
import { RepertoiresService } from "./repertoires.service";
import { CreateRepertoireDto } from "./dto/create-repertoire.dto";
import { UpdateRepertoireDto } from "./dto/update-repertoire.dto";
import { CreateRepertoireSongDto } from "./dto/create-repertoire-song.dto";
import { UpdateRepertoireSongDto } from "./dto/update-repertoire-song.dto";
import { CreateRepertoireLinkDto } from "./dto/create-repertoire-link.dto";

@Controller("churches/:churchId/repertoires")
@UseGuards(AuthGuard)
export class RepertoiresController {
  private readonly logger = new Logger(RepertoiresController.name);

  constructor(private readonly repertoiresService: RepertoiresService) {}

  @Get()
  async list(
    @Param("churchId") churchId: string,
    @Req() req: any,
    @Query("q") q?: string,
    @Query("ministryId") ministryId?: string,
    @Query("eventId") eventId?: string,
    @Query("scheduleId") scheduleId?: string,
    @Query("take") take?: string,
    @Query("cursor") cursor?: string,
  ) {
    const userId = req?.user?.id || req?.userId;

    this.logger.log(
      `GET /churches/${churchId}/repertoires userId=${userId}`,
    );

    return this.repertoiresService.list(churchId, userId, {
      q,
      ministryId,
      eventId,
      scheduleId,
      take: Number(take || 20),
      cursor,
    });
  }

  @Get(":id")
  async getOne(
    @Param("churchId") churchId: string,
    @Param("id") id: string,
    @Req() req: any,
  ) {
    const userId = req?.user?.id || req?.userId;

    this.logger.log(
      `GET /churches/${churchId}/repertoires/${id} userId=${userId}`,
    );

    return this.repertoiresService.getOne(churchId, userId, id);
  }

  @Post()
  async create(
    @Param("churchId") churchId: string,
    @Body() dto: CreateRepertoireDto,
    @Req() req: any,
  ) {
    const userId = req?.user?.id || req?.userId;

    this.logger.log(
      `POST /churches/${churchId}/repertoires userId=${userId}`,
    );

    return this.repertoiresService.create(churchId, userId, dto);
  }

  @Patch(":id")
  async update(
    @Param("churchId") churchId: string,
    @Param("id") id: string,
    @Body() dto: UpdateRepertoireDto,
    @Req() req: any,
  ) {
    const userId = req?.user?.id || req?.userId;

    this.logger.log(
      `PATCH /churches/${churchId}/repertoires/${id} userId=${userId}`,
    );

    return this.repertoiresService.update(churchId, userId, id, dto);
  }

  @Delete(":id")
  async remove(
    @Param("churchId") churchId: string,
    @Param("id") id: string,
    @Req() req: any,
  ) {
    const userId = req?.user?.id || req?.userId;

    this.logger.log(
      `DELETE /churches/${churchId}/repertoires/${id} userId=${userId}`,
    );

    return this.repertoiresService.remove(churchId, userId, id);
  }

  @Post(":id/songs")
  async addSong(
    @Param("churchId") churchId: string,
    @Param("id") id: string,
    @Body() dto: CreateRepertoireSongDto,
    @Req() req: any,
  ) {
    const userId = req?.user?.id || req?.userId;

    this.logger.log(
      `POST /churches/${churchId}/repertoires/${id}/songs userId=${userId}`,
    );

    return this.repertoiresService.addSong(churchId, userId, id, dto);
  }

  @Patch(":id/songs/:songId")
  async updateSong(
    @Param("churchId") churchId: string,
    @Param("id") id: string,
    @Param("songId") songId: string,
    @Body() dto: UpdateRepertoireSongDto,
    @Req() req: any,
  ) {
    const userId = req?.user?.id || req?.userId;

    this.logger.log(
      `PATCH /churches/${churchId}/repertoires/${id}/songs/${songId} userId=${userId}`,
    );

    return this.repertoiresService.updateSong(
      churchId,
      userId,
      id,
      songId,
      dto,
    );
  }

  @Delete(":id/songs/:songId")
  async removeSong(
    @Param("churchId") churchId: string,
    @Param("id") id: string,
    @Param("songId") songId: string,
    @Req() req: any,
  ) {
    const userId = req?.user?.id || req?.userId;

    this.logger.log(
      `DELETE /churches/${churchId}/repertoires/${id}/songs/${songId} userId=${userId}`,
    );

    return this.repertoiresService.removeSong(
      churchId,
      userId,
      id,
      songId,
    );
  }

  @Post(":id/songs/:songId/links")
  async addSongLink(
    @Param("churchId") churchId: string,
    @Param("id") id: string,
    @Param("songId") songId: string,
    @Body() dto: CreateRepertoireLinkDto,
    @Req() req: any,
  ) {
    const userId = req?.user?.id || req?.userId;

    this.logger.log(
      `POST /churches/${churchId}/repertoires/${id}/songs/${songId}/links userId=${userId}`,
    );

    return this.repertoiresService.addSongLink(
      churchId,
      userId,
      id,
      songId,
      dto,
    );
  }

  @Delete(":id/songs/:songId/links/:linkId")
  async removeSongLink(
    @Param("churchId") churchId: string,
    @Param("id") id: string,
    @Param("songId") songId: string,
    @Param("linkId") linkId: string,
    @Req() req: any,
  ) {
    const userId = req?.user?.id || req?.userId;

    this.logger.log(
      `DELETE /churches/${churchId}/repertoires/${id}/songs/${songId}/links/${linkId} userId=${userId}`,
    );

    return this.repertoiresService.removeSongLink(
      churchId,
      userId,
      id,
      songId,
      linkId,
    );
  }
}