// src/notifications/notifications.controller.ts

import {
  Controller,
  Get,
  Param,
  Patch,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { NotificationsService } from "./notifications.service";
import { AuthGuard } from "../auth/auth.guard";

@Controller("notifications")
@UseGuards(AuthGuard)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  // GET /notifications?limit=40
  @Get()
  async list(@Req() req: any, @Query("limit") limit?: string) {
    return this.notificationsService.listByUser(req.user.id, { limit });
  }

  // GET /notifications/unread-count
  // ⚠️ deve vir ANTES de :id para não conflitar
  @Get("unread-count")
  async unreadCount(@Req() req: any) {
    const count = await this.notificationsService.countUnread(req.user.id);
    return { count };
  }

  // PATCH /notifications/read-all
  // ⚠️ deve vir ANTES de :id para não conflitar
  @Patch("read-all")
  async markAllRead(@Req() req: any) {
    return this.notificationsService.markAllRead(req.user.id);
  }

  // PATCH /notifications/:id/read
  @Patch(":id/read")
  async markOneRead(@Req() req: any, @Param("id") id: string) {
    return this.notificationsService.markOneRead(id, req.user.id);
  }
}