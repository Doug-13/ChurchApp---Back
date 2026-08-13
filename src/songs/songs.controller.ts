import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { AuthGuard } from "../auth/auth.guard";
import { CreateSongDto } from "./dto/create-song.dto";
import { UpdateSongDto } from "./dto/update-song.dto";
import { SongsService } from "./songs.service";

@Controller("churches/:churchId/songs")
@UseGuards(AuthGuard)
export class SongsController {
  constructor(private readonly songs: SongsService) {}
  private userId(req: any) { return req?.user?.id || req?.userId; }
  @Get() list(@Param("churchId") churchId: string, @Req() req: any, @Query("q") q = "") {
    return this.songs.list(churchId, this.userId(req), q);
  }
  @Get(":id") getOne(@Param("churchId") churchId: string, @Param("id") id: string, @Req() req: any) {
    return this.songs.getOne(churchId, this.userId(req), id);
  }
  @Post() create(@Param("churchId") churchId: string, @Req() req: any, @Body() dto: CreateSongDto) {
    return this.songs.create(churchId, this.userId(req), dto);
  }
  @Patch(":id") update(@Param("churchId") churchId: string, @Param("id") id: string, @Req() req: any, @Body() dto: UpdateSongDto) {
    return this.songs.update(churchId, this.userId(req), id, dto);
  }
  @Delete(":id") archive(@Param("churchId") churchId: string, @Param("id") id: string, @Req() req: any) {
    return this.songs.archive(churchId, this.userId(req), id);
  }
}
