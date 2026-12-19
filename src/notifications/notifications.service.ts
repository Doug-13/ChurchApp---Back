// src/notifications/notifications.service.ts

import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { NotificationType } from "@prisma/client";

import { PrismaService } from "../prisma/prisma.service";
import { admin, initFirebaseAdmin } from "../auth/firebase-admin";

const DEFAULT_LIMIT = 40;
const MAX_LIMIT = 100;
const FCM_BATCH_SIZE = 500;

// "Quarta-feira", "quarta", "Qua" → "qua". Sábado/Sabado → "sab".
function dayKey(value: string) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .slice(0, 3);
}

export interface CreateNotificationDto {
  userId: string;
  churchId?: string;
  type: NotificationType;
  title: string;
  body?: string;
  iconKey?: string;
  color?: string;
  refType?: string;
  refId?: string;
}

export interface NotificationPayload {
  type: NotificationType;
  title: string;
  body?: string;
  iconKey?: string;
  color?: string;
  refType?: string;
  refId?: string;
}

export interface RegisterDeviceDto {
  token: string;
  platform?: string;
  deviceName?: string;
}

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
  ) {
    initFirebaseAdmin();
  }

  async listByUser(
    userId: string,
    { limit }: { limit?: string } = {},
  ) {
    const parsed = Number(limit ?? DEFAULT_LIMIT);

    const take = Math.min(
      Number.isFinite(parsed) && parsed > 0
        ? parsed
        : DEFAULT_LIMIT,
      MAX_LIMIT,
    );

    const items =
      await this.prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take,
      });

    return { items };
  }

  async countUnread(userId: string) {
    return this.prisma.notification.count({
      where: {
        userId,
        read: false,
      },
    });
  }

  async markOneRead(
    notificationId: string,
    userId: string,
  ) {
    const notification =
      await this.prisma.notification.findUnique({
        where: { id: notificationId },
      });

    if (!notification) {
      throw new NotFoundException(
        "Notificação não encontrada.",
      );
    }

    if (notification.userId !== userId) {
      throw new ForbiddenException(
        "Acesso negado.",
      );
    }

    if (notification.read) {
      return notification;
    }

    return this.prisma.notification.update({
      where: { id: notificationId },
      data: {
        read: true,
        readAt: new Date(),
      },
    });
  }

  async markAllRead(userId: string) {
    const result =
      await this.prisma.notification.updateMany({
        where: {
          userId,
          read: false,
        },
        data: {
          read: true,
          readAt: new Date(),
        },
      });

    return {
      ok: true,
      updated: result.count,
    };
  }

  async registerDevice(
    userId: string,
    data: RegisterDeviceDto,
  ) {
    const token = String(
      data?.token || "",
    ).trim();

    if (!token) {
      throw new BadRequestException(
        "Token FCM não informado.",
      );
    }

    const platform = String(
      data?.platform || "android",
    )
      .trim()
      .toLowerCase();

    const deviceName = data?.deviceName
      ? String(data.deviceName).trim()
      : null;

    const device =
      await this.prisma.pushDevice.upsert({
        where: { token },
        create: {
          userId,
          token,
          platform,
          deviceName,
          active: true,
          lastSeenAt: new Date(),
        },
        update: {
          userId,
          platform,
          deviceName,
          active: true,
          lastSeenAt: new Date(),
        },
      });

    return {
      ok: true,
      device,
    };
  }

  async unregisterDevice(
    userId: string,
    token: string,
  ) {
    const normalizedToken = String(
      token || "",
    ).trim();

    if (!normalizedToken) {
      return {
        ok: true,
        updated: 0,
      };
    }

    const result =
      await this.prisma.pushDevice.updateMany({
        where: {
          userId,
          token: normalizedToken,
        },
        data: {
          active: false,
          lastSeenAt: new Date(),
        },
      });

    return {
      ok: true,
      updated: result.count,
    };
  }

  private normalizeDataValue(
    value:
      | string
      | number
      | boolean
      | null
      | undefined,
  ) {
    if (
      value === null ||
      value === undefined
    ) {
      return "";
    }

    return String(value);
  }

  private isInvalidTokenError(
    code?: string,
  ) {
    return [
      "messaging/registration-token-not-registered",
      "messaging/invalid-registration-token",
      "messaging/invalid-argument",
    ].includes(String(code || ""));
  }

  async sendPushToUser(
    userId: string,
    payload: NotificationPayload,
  ) {
    const devices =
      await this.prisma.pushDevice.findMany({
        where: {
          userId,
          active: true,
        },
        select: {
          id: true,
          token: true,
        },
      });

    if (!devices.length) {
      return {
        sent: 0,
        failed: 0,
      };
    }

    let sent = 0;
    let failed = 0;

    for (
      let start = 0;
      start < devices.length;
      start += FCM_BATCH_SIZE
    ) {
      const batch = devices.slice(
        start,
        start + FCM_BATCH_SIZE,
      );

      const tokens = batch.map(
        (device) => device.token,
      );

      try {
        const response =
          await admin.messaging().sendEachForMulticast({
            tokens,
            notification: {
              title: payload.title,
              body: payload.body || "",
            },
            data: {
              type: this.normalizeDataValue(
                payload.type,
              ),
              title: this.normalizeDataValue(
                payload.title,
              ),
              body: this.normalizeDataValue(
                payload.body,
              ),
              refType: this.normalizeDataValue(
                payload.refType,
              ),
              refId: this.normalizeDataValue(
                payload.refId,
              ),
              iconKey: this.normalizeDataValue(
                payload.iconKey,
              ),
              color: this.normalizeDataValue(
                payload.color,
              ),
            },
            android: {
              priority: "high",
              notification: {
                sound: "default",
              },
            },
          });

        sent += response.successCount;
        failed += response.failureCount;

        const invalidTokens: string[] = [];

        response.responses.forEach(
          (item, index) => {
            if (item.success) return;

            const errorCode =
              item.error?.code || "";

            console.warn(
              "[NotificationsService] erro FCM:",
              {
                token:
                  `${tokens[index]?.slice(0, 20)}...`,
                code: errorCode,
                message: item.error?.message,
              },
            );

            if (
              this.isInvalidTokenError(
                errorCode,
              )
            ) {
              invalidTokens.push(
                tokens[index],
              );
            }
          },
        );

        if (invalidTokens.length > 0) {
          await this.prisma.pushDevice.updateMany({
            where: {
              token: {
                in: invalidTokens,
              },
            },
            data: {
              active: false,
            },
          });
        }
      } catch (error) {
        console.error(
          "[NotificationsService] erro ao enviar FCM:",
          error,
        );

        failed += batch.length;
      }
    }

    return { sent, failed };
  }

  async createOne(
    data: CreateNotificationDto,
    sendPush = true,
  ) {
    const notification =
      await this.prisma.notification.create({
        data,
      });

    if (sendPush) {
      try {
        await this.sendPushToUser(
          data.userId,
          {
            type: data.type,
            title: data.title,
            body: data.body,
            iconKey: data.iconKey,
            color: data.color,
            refType: data.refType,
            refId: data.refId,
          },
        );
      } catch (error) {
        console.error(
          "[NotificationsService] notificação salva, mas push falhou:",
          error,
        );
      }
    }

    return notification;
  }

  async broadcastToChurch(
    churchId: string,
    payload: Omit<
      CreateNotificationDto,
      "userId" | "churchId"
    >,
    excludeUserIds: string[] = [],
  ) {
    const members =
      await this.prisma.churchMember.findMany({
        where: {
          churchId,
          status: "ACTIVE",
          ...(excludeUserIds.length > 0
            ? {
                userId: {
                  notIn: excludeUserIds,
                },
              }
            : {}),
        },
        select: {
          userId: true,
        },
      });

    if (!members.length) {
      return {
        created: 0,
        pushSent: 0,
        pushFailed: 0,
      };
    }

    const userIds = [
      ...new Set(
        members.map(
          (member) => member.userId,
        ),
      ),
    ];

    const result =
      await this.prisma.notification.createMany({
        data: userIds.map(
          (userId) => ({
            userId,
            churchId,
            ...payload,
          }),
        ),
      });

    let pushSent = 0;
    let pushFailed = 0;

    for (const userId of userIds) {
      const pushResult =
        await this.sendPushToUser(
          userId,
          payload,
        );

      pushSent += pushResult.sent;
      pushFailed += pushResult.failed;
    }

    return {
      created: result.count,
      pushSent,
      pushFailed,
    };
  }

  async notifyAdmins(
    churchId: string,
    payload: Omit<
      CreateNotificationDto,
      "userId" | "churchId"
    >,
  ) {
    const admins =
      await this.prisma.churchMember.findMany({
        where: {
          churchId,
          status: "ACTIVE",
          role: {
            in: [
              "OWNER",
              "ADMIN",
            ],
          },
        },
        select: {
          userId: true,
        },
      });

    if (!admins.length) {
      return {
        created: 0,
        pushSent: 0,
        pushFailed: 0,
      };
    }

    const userIds = [
      ...new Set(
        admins.map(
          (item) => item.userId,
        ),
      ),
    ];

    const result =
      await this.prisma.notification.createMany({
        data: userIds.map(
          (userId) => ({
            userId,
            churchId,
            ...payload,
          }),
        ),
      });

    let pushSent = 0;
    let pushFailed = 0;

    for (const userId of userIds) {
      const pushResult =
        await this.sendPushToUser(
          userId,
          payload,
        );

      pushSent += pushResult.sent;
      pushFailed += pushResult.failed;
    }

    return {
      created: result.count,
      pushSent,
      pushFailed,
    };
  }

  async deleteOldRead(days = 90) {
    const cutoff = new Date();

    cutoff.setDate(
      cutoff.getDate() - days,
    );

    const result =
      await this.prisma.notification.deleteMany({
        where: {
          read: true,
          createdAt: {
            lt: cutoff,
          },
        },
      });

    return {
      deleted: result.count,
    };
  }

  // ── Lembrete de reunião de célula ───────────────────────────────────────
  //
  // Chamado uma vez por dia por um cron externo (POST /notifications/jobs/cell-reminders).
  // Avisa membros, líder e vice das células cujo meetingDay é hoje (fuso de Brasília).
  // Idempotente: se a célula já recebeu o lembrete nas últimas 18h, pula.

  async sendCellMeetingReminders(now = new Date()) {
    const weekday = new Intl.DateTimeFormat("pt-BR", {
      weekday: "long",
      timeZone: "America/Sao_Paulo",
    }).format(now);
    const todayKey = dayKey(weekday);

    const cells = await this.prisma.cell.findMany({
      where: { meetingDay: { not: null } },
      select: {
        id: true,
        churchId: true,
        name: true,
        meetingDay: true,
        meetingTime: true,
        leader: { select: { userId: true } },
        viceLeader: { select: { userId: true } },
        members: { select: { member: { select: { userId: true } } } },
      },
    });

    const since = new Date(now.getTime() - 18 * 60 * 60 * 1000);
    let cellsNotified = 0;
    let created = 0;

    for (const cell of cells) {
      if (dayKey(cell.meetingDay || "") !== todayKey) continue;

      const already = await this.prisma.notification.findFirst({
        where: {
          type: "CELL_MEETING",
          refType: "cell",
          refId: cell.id,
          createdAt: { gte: since },
        },
        select: { id: true },
      });
      if (already) continue;

      const candidateIds = [
        cell.leader?.userId,
        cell.viceLeader?.userId,
        ...cell.members.map((m) => m.member?.userId),
      ].filter((v): v is string => !!v);
      if (!candidateIds.length) continue;

      const active = await this.prisma.churchMember.findMany({
        where: {
          churchId: cell.churchId,
          status: "ACTIVE",
          userId: { in: [...new Set(candidateIds)] },
        },
        select: { userId: true },
      });

      const payload = {
        type: "CELL_MEETING" as NotificationType,
        title: `Hoje tem reunião: ${cell.name}`,
        body: cell.meetingTime
          ? `Encontro às ${cell.meetingTime}. Te esperamos!`
          : "Te esperamos no encontro de hoje!",
        refType: "cell",
        refId: cell.id,
      };

      for (const { userId } of active) {
        await this.createOne({ userId, churchId: cell.churchId, ...payload });
        created += 1;
      }
      if (active.length) cellsNotified += 1;
    }

    return { weekday, cellsNotified, created };
  }
}
