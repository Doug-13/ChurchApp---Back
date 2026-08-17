// src/notifications/notifications.controller.ts

import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";

import { NotificationsService } from "./notifications.service";
import { AuthGuard } from "../auth/auth.guard";

@Controller("notifications")
@UseGuards(AuthGuard)
export class NotificationsController {
  constructor(
    private readonly notificationsService:
      NotificationsService,
  ) {}

  @Get()
  async list(
    @Req() req: any,
    @Query("limit") limit?: string,
  ) {
    return this.notificationsService.listByUser(
      req.user.id,
      { limit },
    );
  }

  @Get("unread-count")
  async unreadCount(
    @Req() req: any,
  ) {
    const count =
      await this.notificationsService.countUnread(
        req.user.id,
      );

    return { count };
  }

  @Post("device")
  async registerDevice(
    @Req() req: any,
    @Body()
    body: {
      token: string;
      platform?: string;
      deviceName?: string;
    },
  ) {
    return this.notificationsService.registerDevice(
      req.user.id,
      body,
    );
  }

  @Patch("device/unregister")
  async unregisterDevice(
    @Req() req: any,
    @Body()
    body: {
      token: string;
    },
  ) {
    return this.notificationsService.unregisterDevice(
      req.user.id,
      body?.token,
    );
  }

  @Patch("read-all")
  async markAllRead(
    @Req() req: any,
  ) {
    return this.notificationsService.markAllRead(
      req.user.id,
    );
  }

  @Patch(":id/read")
  async markOneRead(
    @Req() req: any,
    @Param("id") id: string,
  ) {
    return this.notificationsService.markOneRead(
      id,
      req.user.id,
    );
  }
}
