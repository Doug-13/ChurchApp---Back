// src/users/users.controller.ts
import { Body, Controller, Get, Patch, Req, UseGuards } from "@nestjs/common";
import { AuthGuard } from "../auth/auth.guard";
import { UsersService } from "./users.service";
import { UpdateMeDto } from "./dto/update-me.dto";

@Controller("users")
@UseGuards(AuthGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get("me")
  me(@Req() req: any) {
    console.log("🟩 [UsersController] GET /users/me => req.user", req.user);
    return req.user;
  }

  // ✅ NOVO: PATCH /users/me
  @Patch("me")
  async updateMe(@Req() req: any, @Body() dto: UpdateMeDto) {
    console.log("🟨 [UsersController] PATCH /users/me => req.user", req.user);
    console.log("🟨 [UsersController] PATCH /users/me => dto", dto);

    const updated = await this.usersService.updateMe(req.user?.id, dto);

    // opcional: se você quer que o GET /users/me reflita imediatamente,
    // você pode atualizar req.user também:
    req.user = updated;

    console.log("🟩 [UsersController] PATCH /users/me => updated", updated);
    return updated;
  }

  @Get("me/dashboard")
  async myDashboard(@Req() req: any) {
    console.log("🟩 [UsersController] GET /users/me/dashboard userId", req.user?.id);
    return this.usersService.getMyDashboard(req.user.id);
  }

  @Get("me/ministries")
  async myMinistries(@Req() req: any) {
    console.log("🟩 [UsersController] GET /users/me/ministries userId", req.user?.id);
    return this.usersService.getMyMinistries(req.user.id);
  }

  @Get("me/leader-cells")
  async myLeaderCells(@Req() req: any) {
    console.log("🟩 [UsersController] GET /users/me/leader-cells userId", req.user?.id);
    return this.usersService.getMyLeaderCells(req.user.id);
  }
}
