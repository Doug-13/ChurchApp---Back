import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "../auth/auth.guard";
import { ChurchesService } from "./churches.service";
import { CreateChurchDto } from "./dto/create-church.dto";
import { UpdateChurchProfileDto } from "./dto/update-church-profile.dto";
import { UpdateTerminologyDto } from "./dto/update-terminology.dto";
import { UpdateGivingDto } from "./dto/update-giving.dto";

@Controller("churches")
export class ChurchesController {
  constructor(private readonly churches: ChurchesService) { }

  // ── Criar igreja (vira OWNER + seta activeChurchId) ───────────────────────
  @UseGuards(AuthGuard)
  @Post()
  create(@Body() dto: CreateChurchDto, @Req() req: any) {
    return this.churches.create(dto, req.user.id);
  }

  // ── Minhas igrejas ────────────────────────────────────────────────────────
  @UseGuards(AuthGuard)
  @Get("mine")
  mine(@Req() req: any) {
    return this.churches.myChurches(req.user.id);
  }

  // ── Lista pública (busca) ─────────────────────────────────────────────────
  @Get("public")
  listPublic(@Query("q") q?: string) {
    return this.churches.listPublic(q);
  }

  // ── Entrar na igreja (PENDING ou ACTIVE) ──────────────────────────────────
  @UseGuards(AuthGuard)
  @Post(":id/join")
  join(@Param("id") id: string, @Req() req: any) {
    return this.churches.join(id, req.user.id);
  }

  // ── Entrar por código (slug) — inclui igrejas privadas ───────────────────
  @UseGuards(AuthGuard)
  @Post("join-by-code")
  joinByCode(@Body() body: { code?: string }, @Req() req: any) {
    return this.churches.joinByCode(String(body?.code ?? ""), req.user.id);
  }

  // ── Cancelar a própria solicitação pendente ──────────────────────────────
  @UseGuards(AuthGuard)
  @Delete(":id/join")
  cancelJoin(@Param("id") id: string, @Req() req: any) {
    return this.churches.cancelJoinRequest(id, req.user.id);
  }

  // ── Admin: listar pendentes ───────────────────────────────────────────────
  @UseGuards(AuthGuard)
  @Get(":id/pending")
  pending(@Param("id") id: string, @Req() req: any) {
    return this.churches.listPending(id, req.user.id);
  }

  // ── Admin: aprovar membro ─────────────────────────────────────────────────
  @UseGuards(AuthGuard)
  @Patch(":id/members/:userId/approve")
  approve(
    @Param("id") id: string,
    @Param("userId") targetUserId: string,
    @Req() req: any,
  ) {
    return this.churches.approveMember(id, targetUserId, req.user.id);
  }

  // ── Admin: rejeitar membro ────────────────────────────────────────────────
  @UseGuards(AuthGuard)
  @Patch(":id/members/:userId/reject")
  reject(
    @Param("id") id: string,
    @Param("userId") targetUserId: string,
    @Req() req: any,
  ) {
    return this.churches.rejectMember(id, targetUserId, req.user.id);
  }

  // ── Admin: bloquear membro ────────────────────────────────────────────────
  @UseGuards(AuthGuard)
  @Patch(":id/members/:userId/block")
  block(
    @Param("id") id: string,
    @Param("userId") targetUserId: string,
    @Req() req: any,
  ) {
    return this.churches.blockMember(id, targetUserId, req.user.id);
  }

  // ── Admin: listar e desbloquear membros bloqueados ───────────────────────
  @UseGuards(AuthGuard)
  @Get(":id/blocked")
  blocked(@Param("id") id: string, @Req() req: any) {
    return this.churches.listBlocked(id, req.user.id);
  }

  @UseGuards(AuthGuard)
  @Patch(":id/members/:userId/unblock")
  unblock(
    @Param("id") id: string,
    @Param("userId") targetUserId: string,
    @Req() req: any,
  ) {
    return this.churches.unblockMember(id, targetUserId, req.user.id);
  }

  // ── Listar usuários ativos da igreja (para dropdowns no app) ─────────────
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

  // ── Buscar terminologia da igreja ─────────────────────────────────────────
  // GET /churches/:id/terminology
  // Qualquer membro ativo pode ler — o app usa isso para exibir os termos
  // corretos em todas as telas (Células → Grupos, Membros → Congregados, etc.)
  @UseGuards(AuthGuard)
  @Get(":id/terminology")
  getTerminology(@Param("id") id: string, @Req() req: any) {
    return this.churches.getTerminology(id, req.user.id);
  }

  // ── Atualizar terminologia da igreja ──────────────────────────────────────
  // PATCH /churches/:id/terminology
  // Somente OWNER/ADMIN. Faz merge: chaves não enviadas são mantidas intactas.
  @UseGuards(AuthGuard)
  @Patch(":id/terminology")
  updateTerminology(
    @Param("id") id: string,
    @Body() dto: UpdateTerminologyDto,
    @Req() req: any,
  ) {
    return this.churches.updateTerminology(id, req.user.id, dto);
  }

  // ── Contribuição (dízimos e ofertas) ─────────────────────────────────────
  // GET /churches/:id/giving — qualquer membro ativo (inclui "PIX copia e cola")
  @UseGuards(AuthGuard)
  @Get(":id/giving")
  getGiving(@Param("id") id: string, @Req() req: any) {
    return this.churches.getGiving(id, req.user.id);
  }

  // PUT /churches/:id/giving — somente OWNER/ADMIN; substitui a configuração
  @UseGuards(AuthGuard)
  @Put(":id/giving")
  updateGiving(
    @Param("id") id: string,
    @Body() dto: UpdateGivingDto,
    @Req() req: any,
  ) {
    return this.churches.updateGiving(id, req.user.id, dto);
  }

  // ── Buscar igreja por id ──────────────────────────────────────────────────
  // ⚠️  Mantida após as rotas de terminology para que o NestJS não confunda
  //     ":id" com "terminology" (rotas estáticas têm prioridade sobre dinâmicas
  //     quando declaradas primeiro, mas deixar as estáticas antes é mais seguro)
  @UseGuards(AuthGuard)
  @Get(":id")
  getById(@Param("id") id: string) {
    return this.churches.getChurchById(id);
  }

  // ── Atualizar perfil da igreja (OWNER/ADMIN) ──────────────────────────────
  @UseGuards(AuthGuard)
  @Patch(":id/profile")
  updateProfile(
    @Param("id") id: string,
    @Body() dto: UpdateChurchProfileDto,
    @Req() req: any,
  ) {
    return this.churches.updateChurchProfile(req.user.id, id, dto);
  }
}