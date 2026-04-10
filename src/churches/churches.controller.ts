import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { AuthGuard } from "../auth/auth.guard";
import { ChurchesService } from "./churches.service";
import { CreateChurchDto } from "./dto/create-church.dto";
import { UpdateChurchProfileDto } from "./dto/update-church-profile.dto";

@Controller("churches")
export class ChurchesController {
  constructor(private readonly churches: ChurchesService) { }

  // Criar igreja (vira OWNER + seta activeChurchId)
  @UseGuards(AuthGuard)
  @Post()
  create(@Body() dto: CreateChurchDto, @Req() req: any) {
    return this.churches.create(dto, req.user.id);
  }

  // Minhas igrejas
  @UseGuards(AuthGuard)
  @Get("mine")
  mine(@Req() req: any) {
    return this.churches.myChurches(req.user.id);
  }

  // Lista pública (busca)
  @Get("public")
  listPublic(@Query("q") q?: string) {
    return this.churches.listPublic(q);
  }

  // Entrar na igreja (PENDING ou ACTIVE)
  @UseGuards(AuthGuard)
  @Post(":id/join")
  join(@Param("id") id: string, @Req() req: any) {
    return this.churches.join(id, req.user.id);
  }

  // Admin: listar pendentes
  @UseGuards(AuthGuard)
  @Get(":id/pending")
  pending(@Param("id") id: string, @Req() req: any) {
    return this.churches.listPending(id, req.user.id);
  }

  // Admin: aprovar
  @UseGuards(AuthGuard)
  @Patch(":id/members/:userId/approve")
  approve(@Param("id") id: string, @Param("userId") targetUserId: string, @Req() req: any) {
    return this.churches.approveMember(id, targetUserId, req.user.id);
  }

  // Admin: rejeitar (remove a solicitação)
  @UseGuards(AuthGuard)
  @Patch(":id/members/:userId/reject")
  reject(@Param("id") id: string, @Param("userId") targetUserId: string, @Req() req: any) {
    return this.churches.rejectMember(id, targetUserId, req.user.id);
  }

  // Admin: bloquear
  @UseGuards(AuthGuard)
  @Patch(":id/members/:userId/block")
  block(@Param("id") id: string, @Param("userId") targetUserId: string, @Req() req: any) {
    return this.churches.blockMember(id, targetUserId, req.user.id);
  }

  // ✅ NOVO: listar usuários (User) ativos da igreja (para preencher dropdowns no app)
  @UseGuards(AuthGuard)
  @Get(":id/users")
  listUsers(
    @Param("id") id: string,
    @Req() req: any,
    @Query("q") q = "",
    @Query("take") take?: string,
    @Query("cursor") cursor?: string,
  ) {
    return this.churches.listChurchUsers({
      churchId: id,
      requesterUserId: req.user.id,
      q,
      take: take ? Number(take) : 30,
      cursor: cursor || null,
    });
  }

  // Buscar igreja por id
  @UseGuards(AuthGuard)
  @Get(":id")
  getById(@Param("id") id: string, @Req() req: any) {
    // opcional: você pode validar se o user faz parte (depende do seu app)
    return this.churches.getChurchById(id);
  }

  // Atualizar perfil da igreja (OWNER/ADMIN)
  @UseGuards(AuthGuard)
  @Patch(":id/profile")
  updateProfile(@Param("id") id: string, @Body() dto: UpdateChurchProfileDto, @Req() req: any) {
    return this.churches.updateChurchProfile(req.user.id, id, dto);
  }
}