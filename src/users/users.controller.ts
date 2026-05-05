import { Body, Controller, Get, Param, Patch, Req, UseGuards } from "@nestjs/common";
import { AuthGuard } from "../auth/auth.guard";
import { UsersService } from "./users.service";
import { UpdateMeDto } from "./dto/update-me.dto";

@Controller("users")
@UseGuards(AuthGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) { }

  @Get("me")
  me(@Req() req: any) {
    console.log("🟩 [UsersController] GET /users/me => req.user", req.user);
    return req.user;
  }

  @Patch("me")
  async updateMe(@Req() req: any, @Body() dto: UpdateMeDto) {
    console.log("🟨 [UsersController] PATCH /users/me => req.user", req.user);
    console.log("🟨 [UsersController] PATCH /users/me => dto", dto);
    const updated = await this.usersService.updateMe(req.user?.id, dto);
    req.user = updated;
    console.log("🟩 [UsersController] PATCH /users/me => updated", updated);
    return updated;
  }

  @Get("members")
  async churchMembers(@Req() req: any) {
    console.log("🟩 [UsersController] GET /users/members userId", req.user?.id);
    return this.usersService.getChurchMembers(req.user.id);
  }

  // ✅ deve vir ANTES de me/dashboard para não conflitar
  @Get("members/:userId/full")
  async getMemberFull(@Req() req: any, @Param("userId") targetUserId: string) {
    console.log("🟩 [UsersController] GET /users/members/:userId/full", targetUserId);
    return this.usersService.getMemberFull(req.user.id, targetUserId);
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