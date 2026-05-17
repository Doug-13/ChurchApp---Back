// src/users/users.controller.ts
import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Put,
  Req,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "../auth/auth.guard";
import { UsersService } from "./users.service";
import { UpdateMeDto } from "./dto/update-me.dto";
import { UpdatePermissionsDto } from "./dto/update-permissions.dto";

@Controller("users")
@UseGuards(AuthGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  // ── GET /users/me ──────────────────────────────────────────────────────────
  // Chama getMe() para garantir que membership (role + extraPermissions)
  // seja sempre incluído na resposta — independente do que o AuthGuard colocou
  // em req.user. Isso é necessário para que o AuthContext resolva o role
  // corretamente (ex: OWNER recém criado tem role no ChurchMember, não no User).

  @Get("me")
  async me(@Req() req: any) {
    const userId = req.user?.id;
    console.log("🟩 [UsersController] GET /users/me => userId", userId);
    return this.usersService.getMe(userId);
  }

  // ── PATCH /users/me ────────────────────────────────────────────────────────
  // Atualiza dados do próprio perfil (nome, telefone, endereço, foto, etc).

  @Patch("me")
  async updateMe(@Req() req: any, @Body() dto: UpdateMeDto) {
    console.log("🟨 [UsersController] PATCH /users/me => req.user", req.user);
    console.log("🟨 [UsersController] PATCH /users/me => dto", dto);
    const updated = await this.usersService.updateMe(req.user?.id, dto);
    req.user = updated;
    console.log("🟩 [UsersController] PATCH /users/me => updated", updated);
    return updated;
  }

  // ── GET /users/members ─────────────────────────────────────────────────────
  // Lista todos os membros ativos da igreja ativa do usuário.
  // Retorna role + extraPermissions de cada membro.

  @Get("members")
  async churchMembers(@Req() req: any) {
    console.log("🟩 [UsersController] GET /users/members userId", req.user?.id);
    return this.usersService.getChurchMembers(req.user.id);
  }

  // ── GET /users/members/:userId/full ───────────────────────────────────────
  // Retorna dados completos de um membro específico (com endereço e extraPermissions).
  // Requer role LEADER, ADMIN ou OWNER.
  // ⚠️ Deve vir ANTES de /me/dashboard para não conflitar com o padrão de rota.

  @Get("members/:userId/full")
  async getMemberFull(
    @Req() req: any,
    @Param("userId") targetUserId: string,
  ) {
    console.log("🟩 [UsersController] GET /users/members/:userId/full", targetUserId);
    return this.usersService.getMemberFull(req.user.id, targetUserId);
  }

  // ── PUT /users/members/:userId/permissions ─────────────────────────────────
  // Atualiza o role e as permissões extras (extraPermissions) de um membro.
  // Requer role ADMIN ou OWNER.
  //
  // Body: { role: "LEADER" | "ADMIN" | "MEMBER" | "OWNER", extraPermissions?: Record<string, boolean> }
  // Exemplo:
  //   PUT /users/members/abc123/permissions
  //   { "role": "LEADER", "extraPermissions": { "canPublishNews": true, "canDeleteEvent": false } }

  @Put("members/:userId/permissions")
  async updateMemberPermissions(
    @Req() req: any,
    @Param("userId") targetUserId: string,
    @Body() dto: UpdatePermissionsDto,
  ) {
    console.log(
      "🟩 [UsersController] PUT /users/members/:userId/permissions",
      { targetUserId, dto },
    );
    return this.usersService.updateMemberPermissions(
      req.user.id,
      targetUserId,
      dto,
    );
  }

  // ── GET /users/me/dashboard ────────────────────────────────────────────────
  // Retorna o dashboard do usuário autenticado:
  // célula, ministérios, células lideradas, etc.

  @Get("me/dashboard")
  async myDashboard(@Req() req: any) {
    console.log("🟩 [UsersController] GET /users/me/dashboard userId", req.user?.id);
    return this.usersService.getMyDashboard(req.user.id);
  }

  // ── GET /users/me/ministries ───────────────────────────────────────────────
  // Lista os ministérios do usuário autenticado.

  @Get("me/ministries")
  async myMinistries(@Req() req: any) {
    console.log("🟩 [UsersController] GET /users/me/ministries userId", req.user?.id);
    return this.usersService.getMyMinistries(req.user.id);
  }

  // ── GET /users/me/leader-cells ─────────────────────────────────────────────
  // Lista as células onde o usuário é líder ou vice-líder.

  @Get("me/leader-cells")
  async myLeaderCells(@Req() req: any) {
    console.log("🟩 [UsersController] GET /users/me/leader-cells userId", req.user?.id);
    return this.usersService.getMyLeaderCells(req.user.id);
  }
}