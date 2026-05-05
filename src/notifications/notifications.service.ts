// src/notifications/notifications.service.ts

import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { NotificationType } from "@prisma/client";

const DEFAULT_LIMIT = 40;
const MAX_LIMIT     = 100;

export interface CreateNotificationDto {
  userId:    string;
  churchId?: string;
  type:      NotificationType;
  title:     string;
  body?:     string;
  iconKey?:  string;
  color?:    string;
  refType?:  string; // "news" | "event" | "cell_meeting" | "schedule"
  refId?:    string;
}

@Injectable()
export class NotificationsService {
  constructor(private prisma: PrismaService) {}

  // ===========================================================================
  // GET /notifications
  // ===========================================================================
  async listByUser(userId: string, { limit }: { limit?: string } = {}) {
    const take = Math.min(Number(limit ?? DEFAULT_LIMIT) || DEFAULT_LIMIT, MAX_LIMIT);

    const items = await this.prisma.notification.findMany({
      where:   { userId },
      orderBy: { createdAt: "desc" },
      take,
    });

    return { items };
  }

  // ===========================================================================
  // GET /notifications/unread-count
  // ===========================================================================
  async countUnread(userId: string) {
    return this.prisma.notification.count({
      where: { userId, read: false },
    });
  }

  // ===========================================================================
  // PATCH /notifications/:id/read
  // ===========================================================================
  async markOneRead(notificationId: string, userId: string) {
    const notif = await this.prisma.notification.findUnique({
      where: { id: notificationId },
    });

    if (!notif) {
      throw new NotFoundException("Notificação não encontrada.");
    }

    if (notif.userId !== userId) {
      throw new ForbiddenException("Acesso negado.");
    }

    if (notif.read) return notif; // já lida — sem update desnecessário

    return this.prisma.notification.update({
      where: { id: notificationId },
      data:  { read: true, readAt: new Date() },
    });
  }

  // ===========================================================================
  // PATCH /notifications/read-all
  // ===========================================================================
  async markAllRead(userId: string) {
    const result = await this.prisma.notification.updateMany({
      where: { userId, read: false },
      data:  { read: true, readAt: new Date() },
    });

    return { ok: true, updated: result.count };
  }

  // ===========================================================================
  // Helpers internos (chamar de outros services, ex: NewsService, EventsService)
  // ===========================================================================

  /**
   * Cria uma notificação pontual para um único usuário.
   */
  async createOne(data: CreateNotificationDto) {
    return this.prisma.notification.create({ data });
  }

  /**
   * Broadcast para todos os membros ATIVOS de uma igreja.
   * Ideal para: novo aviso, novo evento.
   *
   * @param excludeUserIds — userIds a pular (ex: o próprio autor)
   */
  async broadcastToChurch(
    churchId: string,
    payload: Omit<CreateNotificationDto, "userId" | "churchId">,
    excludeUserIds: string[] = [],
  ) {
    const members = await this.prisma.churchMember.findMany({
      where: {
        churchId,
        status: "ACTIVE",
        ...(excludeUserIds.length > 0 && {
          userId: { notIn: excludeUserIds },
        }),
      },
      select: { userId: true },
    });

    if (!members.length) return { created: 0 };

    const result = await this.prisma.notification.createMany({
      data: members.map((m) => ({
        userId: m.userId,
        churchId,
        ...payload,
      })),
      skipDuplicates: true,
    });

    return { created: result.count };
  }

  /**
   * Notifica apenas OWNER e ADMIN de uma igreja.
   * Ideal para: novo membro aguardando aprovação (MEMBER_JOIN).
   */
  async notifyAdmins(
    churchId: string,
    payload: Omit<CreateNotificationDto, "userId" | "churchId">,
  ) {
    const admins = await this.prisma.churchMember.findMany({
      where: {
        churchId,
        status: "ACTIVE",
        role: { in: ["OWNER", "ADMIN"] },
      },
      select: { userId: true },
    });

    if (!admins.length) return { created: 0 };

    const result = await this.prisma.notification.createMany({
      data: admins.map((m) => ({
        userId: m.userId,
        churchId,
        ...payload,
      })),
      skipDuplicates: true,
    });

    return { created: result.count };
  }

  /**
   * Remove notificações lidas com mais de `days` dias.
   * Usar em cron job (ex: @nestjs/schedule).
   */
  async deleteOldRead(days = 90) {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);

    const result = await this.prisma.notification.deleteMany({
      where: { read: true, createdAt: { lt: cutoff } },
    });

    return { deleted: result.count };
  }
}