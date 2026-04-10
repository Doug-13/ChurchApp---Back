import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { MinistriesService } from "./ministries.service";
import { CreateMinistryDto } from "./dto/create-ministry.dto";
import { UpdateMinistryDto } from "./dto/update-ministry.dto";
import { AuthGuard } from "../auth/auth.guard";

@UseGuards(AuthGuard)
@Controller()
export class MinistriesController {
  constructor(private readonly service: MinistriesService) {}

  @Get("churches/:churchId/ministries")
  list(
    @Req() req: any,
    @Param("churchId") churchId: string,
    @Query("q") q?: string,
    @Query("take") take?: string,
    @Query("cursor") cursor?: string
  ) {
    return this.service.list(req, churchId, q, Number(take || 20), cursor);
  }

  @Get("churches/:churchId/ministries/:id")
  get(
    @Req() req: any,
    @Param("churchId") churchId: string,
    @Param("id") id: string
  ) {
    return this.service.get(req, churchId, id);
  }

  @Post("churches/:churchId/ministries")
  create(
    @Req() req: any,
    @Param("churchId") churchId: string,
    @Body() dto: CreateMinistryDto
  ) {
    return this.service.create(req, churchId, dto);
  }

  @Patch("churches/:churchId/ministries/:id")
  update(
    @Req() req: any,
    @Param("churchId") churchId: string,
    @Param("id") id: string,
    @Body() dto: UpdateMinistryDto
  ) {
    return this.service.update(req, churchId, id, dto);
  }

  @Delete("churches/:churchId/ministries/:id")
  remove(
    @Req() req: any,
    @Param("churchId") churchId: string,
    @Param("id") id: string
  ) {
    return this.service.remove(req, churchId, id);
  }

  // ✅ CORRETO: rota completa + usa this.service (que existe)
  @Get("churches/:churchId/ministries/:ministryId/members")
  members(
    @Req() req: any,
    @Param("churchId") churchId: string,
    @Param("ministryId") ministryId: string
  ) {
    const userId = req?.user?.id || req?.userId;
    return this.service.listMembers(churchId, userId, ministryId);
  }
}