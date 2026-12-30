// src/events/events.service.ts
// Alterações em relação à versão anterior:
//   - Injeção de NotificationsService
//   - Chamada a notifyEventCreated() no final de createEvent()
//   - Resto do arquivo idêntico ao original

import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { NotificationsService } from "../notifications/notifications.service";
import type { CreateEventDto } from "./dto/create-event.dto";
import type { UpdateEventDto } from "./dto/update-event.dto";
import type { UpsertEventStatisticsDto } from "./dto/upsert-event-statistics.dto";

// ─── Helpers (sem alteração) ──────────────────────────────────────────────────

function isISODate(s: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
}
function isBRDate(s: string) {
  return /^\d{2}\/\d{2}\/\d{4}$/.test(String(s || ""));
}
function brToISO(br: string) {
  const [dd, mm, yyyy] = br.split("/");
  return `${yyyy}-${mm}-${dd}`;
}
function normalizeDateLabel(input: string) {
  const s = String(input || "").trim();
  if (!s) return s;
  if (isISODate(s)) return s;
  if (isBRDate(s)) return brToISO(s);
  return s;
}
function toStringOrNull(v: any) {
  const s = String(v ?? "").trim();
  return s ? s : null;
}
function uniqStrings(arr: any): string[] {
  return Array.from(
    new Set((Array.isArray(arr) ? arr : []).map((x) => String(x)).filter(Boolean)),
  );
}
function findUserInBlocks(blocks: any, userId: string): string | null {
  if (!Array.isArray(blocks)) return null;
  for (const block of blocks) {
    const people = Array.isArray(block?.people) ? block.people : [];
    for (const person of people) {
      if (String(person?.userId || "") === userId) {
        return String(person?.role || block?.title || "Participante").trim();
      }
    }
  }
  return null;
}

// Mapa userId → função de quem está escalado nos blocos do evento.
function collectPeopleFromBlocks(blocks: any): Map<string, string> {
  const out = new Map<string, string>();
  if (!Array.isArray(blocks)) return out;
  for (const block of blocks) {
    const people = Array.isArray(block?.people) ? block.people : [];
    for (const person of people) {
      const uid = String(person?.userId || "").trim();
      if (!uid || out.has(uid)) continue;
      out.set(uid, String(person?.role || block?.title || "Participante").trim());
    }
  }
  return out;
}

function formatDateLabelBR(label: string) {
  return isISODate(label) ? label.split("-").reverse().join("/") : label;
}

// ─── Service ──────────────────────────────────────────────────────────────────

@Injectable()
export class EventsService {
  constructor(
    private prisma: PrismaService,
    private readonly notifications: NotificationsService,  // ← NOVO
  ) {}

  // ── Guards (sem alteração) ────────────────────────────────────────────────

  private async assertChurchMemberActive(churchId: string, userId: string) {
    const member = await this.prisma.churchMember.findFirst({
      where: { churchId, userId, status: "ACTIVE" },
      select: { id: true, role: true },
    });
    if (!member) throw new ForbiddenException("Você não é membro ativo desta igreja.");
    return member;
  }

  private async assertCanManageEvent(churchId: string, userId: string) {
    const member = await this.prisma.churchMember.findFirst({
      where: { churchId, userId, status: "ACTIVE" },
      select: { role: true },
    });
    if (!member) throw new ForbiddenException("Você não é membro ativo desta igreja.");
    if (!["OWNER", "ADMIN", "LEADER"].includes(member.role)) {
      throw new ForbiddenException("Você não tem permissão para gerenciar eventos.");
    }
  }

  private readPermission(extraPermissions: unknown, key: string): boolean {
    let parsed: any = extraPermissions;
    if (typeof parsed === "string") {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        parsed = {};
      }
    }
    return parsed && typeof parsed === "object" && parsed[key] === true;
  }

  private async assertStatisticsPermission(
    churchId: string,
    userId: string,
    mode: "view" | "manage",
  ) {
    if (!userId) throw new ForbiddenException("Usuário não autenticado.");
    const member = await this.prisma.churchMember.findFirst({
      where: { churchId, userId, status: "ACTIVE" },
      select: { role: true, extraPermissions: true },
    });
    if (!member) throw new ForbiddenException("Você não é membro ativo desta igreja.");

    if (["OWNER", "ADMIN"].includes(member.role)) return member;

    const canManage = this.readPermission(
      member.extraPermissions,
      "canManageEventStatistics",
    );
    const canView =
      canManage ||
      this.readPermission(member.extraPermissions, "canViewEventStatistics");

    if (mode === "manage" && !canManage) {
      throw new ForbiddenException("Você não tem permissão para registrar estatísticas.");
    }
    if (mode === "view" && !canView) {
      throw new ForbiddenException("Você não tem permissão para visualizar estatísticas.");
    }
    return member;
  }

  private async getPastEventOrThrow(churchId: string, eventId: string) {
    const event = await this.prisma.event.findFirst({
      where: { id: eventId, churchId },
      select: { id: true, churchId: true, title: true, dateLabel: true, timeLabel: true },
    });
    if (!event) throw new NotFoundException("Evento não encontrado.");

    const eventDate = new Date(
      `${normalizeDateLabel(event.dateLabel)}T${event.timeLabel || "23:59"}:00`,
    );
    if (Number.isNaN(eventDate.getTime())) {
      throw new BadRequestException("A data do evento é inválida.");
    }
    if (eventDate.getTime() > Date.now()) {
      throw new BadRequestException(
        "As estatísticas só podem ser registradas após o evento.",
      );
    }
    return event;
  }

  private async assertMinistriesBelongToChurch(churchId: string, ministryIds: string[]) {
    if (!ministryIds.length) return [];
    const found = await this.prisma.ministry.findMany({
      where: { id: { in: ministryIds }, churchId },
      select: { id: true, name: true, color: true, icon: true, description: true },
    });
    if (found.length !== ministryIds.length) {
      throw new ForbiddenException("Um ou mais ministérios não pertencem a esta igreja.");
    }
    return found;
  }

  // ── Visibility (sem alteração) ────────────────────────────────────────────

  private normalizeVisibility(raw: any): { mode: "all" | "ministries"; ministryIds: string[] } {
    if (!raw || typeof raw !== "object") return { mode: "all", ministryIds: [] };
    const mode = raw?.mode === "ministries" ? "ministries" : "all";
    const mins = Array.isArray(raw?.ministries) ? raw.ministries : [];
    return { mode, ministryIds: uniqStrings(mins.map((m: any) => m?.id)) };
  }

  private async getUserMinistryIds(churchId: string, userId: string): Promise<string[]> {
    const rows = await this.prisma.ministryMember.findMany({
      where: { userId, ministry: { churchId } },
      select: { ministryId: true },
    });
    return rows.map((r) => r.ministryId);
  }

  private canUserSeeEvent(userMinistryIds: string[], evVisibility: any): boolean {
    const v = this.normalizeVisibility(evVisibility);
    if (v.mode === "all") return true;
    if (!v.ministryIds.length) return false;
    const set = new Set(userMinistryIds);
    return v.ministryIds.some((id) => set.has(id));
  }

  // ── Map (sem alteração) ───────────────────────────────────────────────────

  private mapEvent(ev: any) {
    return {
      id: ev.id,
      churchId: ev.churchId,
      title: ev.title,
      description: ev.description,
      dateLabel: ev.dateLabel,
      timeLabel: ev.timeLabel,
      location: ev.location,
      coverImageUrl: ev.coverImageUrl,
      galleryUrls: ev.galleryUrls,
      blocks: ev.blocks,
      visibility: ev.visibility,
      excludedUserIds: ev.excludedUserIds,
      createdById: ev.createdById,
      createdAt: ev.createdAt,
      updatedAt: ev.updatedAt,
      ministries: (ev.ministries ?? []).map((x: any) => ({
        id: x.ministry.id,
        name: x.ministry.name,
        color: x.ministry.color,
        icon: x.ministry.icon,
        description: x.ministry.description,
      })),
      assignments: (ev.assignments ?? []).map((a: any) => ({
        id: a.id,
        memberId: a.memberId,
        userId: a.userId ?? null,
        memberName: a.member?.fullName ?? null,
        memberPhoto: a.member?.photoUrl ?? null,
        roleName: a.roleName,
        status: a.status,
        notes: a.notes ?? null,
      })),
    };
  }

  private get eventInclude() {
    return {
      ministries: { include: { ministry: true } },
      assignments: {
        include: { member: { select: { fullName: true, photoUrl: true } } },
      },
    };
  }

  // ── Notificação de evento (NOVO) ──────────────────────────────────────────
  //
  // Regra:
  //   • visibility.mode === "all"        → broadcast para toda a igreja
  //   • visibility.mode === "ministries" → notifica só membros dos ministérios
  //                                        vinculados ao evento
  //
  // Chamado de forma assíncrona (fire-and-forget).

  private notifyEventCreated(
    event: {
      id: string;
      title: string;
      dateLabel: string;
      visibility: any;
      ministryIds: string[];  // ministérios já vinculados ao evento
    },
    churchId: string,
    creatorUserId: string | null,
  ): void {
    const { mode } = this.normalizeVisibility(event.visibility);

    const notifPayload = {
      type: 'EVENT' as const,
      title: `Novo evento: ${event.title}`,
      body: event.dateLabel ? `Data: ${event.dateLabel}` : undefined,
      refType: 'event',
      refId: event.id,
    };

    const excludeIds = creatorUserId ? [creatorUserId] : [];

    if (mode === "all") {
      // Broadcast para toda a igreja
      this.notifications
        .broadcastToChurch(churchId, notifPayload, excludeIds)
        .catch((err) =>
          console.error('[EventsService] notifyEventCreated (broadcast) =>', err?.message),
        );
      return;
    }

    // Notifica apenas membros dos ministérios vinculados
    if (!event.ministryIds.length) return;

    this.prisma.ministryMember
      .findMany({
        where: { ministryId: { in: event.ministryIds } },
        select: { userId: true },
        distinct: ['userId'],
      })
      .then((rows) => {
        const userIds = rows
          .map((r) => r.userId)
          .filter((uid) => uid && !excludeIds.includes(uid));

        return Promise.all(
          userIds.map((userId) =>
            this.notifications.createOne({ userId, churchId, ...notifPayload }),
          ),
        );
      })
      .catch((err) =>
        console.error('[EventsService] notifyEventCreated (ministries) =>', err?.message),
      );
  }

  // ── Notificação de escala ─────────────────────────────────────────────────
  //
  // Avisa quem foi colocado nos blocos do evento (escala). Na edição, só quem
  // entrou agora (previousBlocks) recebe, para não repetir o aviso a cada save.

  private notifyScheduledPeople(
    event: { id: string; title: string; dateLabel: string; timeLabel?: string | null; blocks: any },
    churchId: string,
    actorUserId: string | null,
    previousBlocks: any = null,
  ): void {
    const current = collectPeopleFromBlocks(event.blocks);
    const before = collectPeopleFromBlocks(previousBlocks);

    const targets = [...current.entries()].filter(
      ([uid]) => uid !== actorUserId && !before.has(uid),
    );
    if (!targets.length) return;

    const when = [formatDateLabelBR(event.dateLabel), event.timeLabel]
      .filter(Boolean)
      .join(" às ");

    this.prisma.churchMember
      .findMany({
        where: { churchId, status: "ACTIVE", userId: { in: targets.map(([uid]) => uid) } },
        select: { userId: true },
      })
      .then((rows) => {
        const active = new Set(rows.map((r) => r.userId));
        return Promise.all(
          targets
            .filter(([uid]) => active.has(uid))
            .map(([userId, role]) =>
              this.notifications.createOne({
                userId,
                churchId,
                type: 'SCHEDULE',
                title: `Você foi escalado: ${role}`,
                body: when ? `${event.title} · ${when}` : event.title,
                refType: 'event',
                refId: event.id,
              }),
            ),
        );
      })
      .catch((err) =>
        console.error('[EventsService] notifyScheduledPeople =>', err?.message),
      );
  }

  // ── createEvent ── ⚠️ ALTERADO: dispara notificação após salvar ──────────

  async createEvent(churchId: string, userId: string, dto: CreateEventDto) {
    if (!userId) throw new ForbiddenException("Usuário não autenticado.");
    await this.assertCanManageEvent(churchId, userId);

    const title = String(dto?.title || "").trim();
    if (!title) throw new BadRequestException("Título é obrigatório.");

    const ministriesInput = Array.isArray(dto?.ministries) ? dto.ministries : [];
    const ministryIds = uniqStrings(ministriesInput.map((m) => m?.id));
    if (!ministryIds.length) throw new BadRequestException("Selecione pelo menos 1 ministério.");
    await this.assertMinistriesBelongToChurch(churchId, ministryIds);

    const created = await this.prisma.event.create({
      data: {
        churchId,
        title,
        description: toStringOrNull(dto?.description),
        dateLabel: normalizeDateLabel(String(dto?.dateLabel || "")),
        timeLabel: toStringOrNull(dto?.timeLabel),
        location: toStringOrNull(dto?.location),
        coverImageUrl: toStringOrNull(dto?.coverImageUrl),
        galleryUrls: Array.isArray(dto?.galleryUrls) ? dto.galleryUrls.filter(Boolean) : [],
        blocks: dto?.blocks ?? null,
        visibility: dto?.visibility ?? null,
        excludedUserIds: uniqStrings(dto?.excludedUserIds),
        createdById: userId,
        ministries: { create: ministryIds.map((ministryId) => ({ ministryId })) },
      },
      include: this.eventInclude,
    });

    // ── Dispara notificações (fire-and-forget) ────────────────────────────
    this.notifyEventCreated(
      {
        id: created.id,
        title: created.title,
        dateLabel: created.dateLabel,
        visibility: created.visibility,
        ministryIds,
      },
      churchId,
      userId,
    );
    this.notifyScheduledPeople(created, churchId, userId);

    return this.mapEvent(created);
  }

  // ── getEvent (sem alteração) ──────────────────────────────────────────────

  async getEvent(churchId: string, userId: string, eventId: string) {
    if (!userId) throw new ForbiddenException("Usuário não autenticado.");
    await this.assertChurchMemberActive(churchId, userId);

    const ev = await this.prisma.event.findFirst({
      where: { id: eventId, churchId },
      include: this.eventInclude,
    });
    if (!ev) throw new NotFoundException("Evento não encontrado.");

    const userMinistryIds = await this.getUserMinistryIds(churchId, userId);
    if (!this.canUserSeeEvent(userMinistryIds, ev.visibility)) {
      throw new ForbiddenException("Você não tem permissão para ver este evento.");
    }

    return this.mapEvent(ev);
  }

  // ── listEvents (sem alteração) ────────────────────────────────────────────

  async listEvents(churchId: string, userId: string) {
    if (!userId) throw new ForbiddenException("Usuário não autenticado.");
    await this.assertChurchMemberActive(churchId, userId);

    const userMinistryIds = await this.getUserMinistryIds(churchId, userId);

    const rows = await this.prisma.event.findMany({
      where: { churchId },
      orderBy: [{ dateLabel: "asc" }, { createdAt: "desc" }],
      include: this.eventInclude,
    });

    return rows
      .filter((ev) => this.canUserSeeEvent(userMinistryIds, ev.visibility))
      .map((ev) => this.mapEvent(ev));
  }

  // ── updateEvent (sem alteração) ───────────────────────────────────────────

  async updateEvent(churchId: string, userId: string, eventId: string, dto: UpdateEventDto) {
    if (!userId) throw new ForbiddenException("Usuário não autenticado.");
    await this.assertCanManageEvent(churchId, userId);

    const existing = await this.prisma.event.findFirst({
      where: { id: eventId, churchId },
      select: { id: true, blocks: true },
    });
    if (!existing) throw new NotFoundException("Evento não encontrado.");

    const ministriesInput = Array.isArray(dto?.ministries) ? dto.ministries : null;
    const ministryIds = ministriesInput ? uniqStrings(ministriesInput.map((m) => m?.id)) : null;
    if (ministryIds?.length === 0) throw new BadRequestException("Selecione pelo menos 1 ministério.");
    if (ministryIds) await this.assertMinistriesBelongToChurch(churchId, ministryIds);

    const dataToSave: any = {
      ...(dto.title !== undefined ? { title: String(dto.title || "").trim() } : {}),
      ...(dto.description !== undefined ? { description: toStringOrNull(dto.description) } : {}),
      ...(dto.dateLabel !== undefined ? { dateLabel: normalizeDateLabel(String(dto.dateLabel || "")) } : {}),
      ...(dto.timeLabel !== undefined ? { timeLabel: toStringOrNull(dto.timeLabel) } : {}),
      ...(dto.location !== undefined ? { location: toStringOrNull(dto.location) } : {}),
      ...(dto.coverImageUrl !== undefined ? { coverImageUrl: toStringOrNull(dto.coverImageUrl) } : {}),
      ...(dto.galleryUrls !== undefined
        ? { galleryUrls: Array.isArray(dto.galleryUrls) ? dto.galleryUrls.filter(Boolean) : [] }
        : {}),
      ...(dto.blocks !== undefined ? { blocks: dto.blocks ?? null } : {}),
      ...(dto.visibility !== undefined ? { visibility: dto.visibility ?? null } : {}),
      ...(dto.excludedUserIds !== undefined ? { excludedUserIds: uniqStrings(dto.excludedUserIds) } : {}),
    };

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.event.update({ where: { id: eventId }, data: dataToSave });
      if (ministryIds) {
        await tx.eventMinistry.deleteMany({ where: { eventId } });
        await tx.eventMinistry.createMany({
          data: ministryIds.map((ministryId) => ({ eventId, ministryId })),
          skipDuplicates: true,
        });
      }
      return tx.event.findFirst({
        where: { id: eventId, churchId },
        include: this.eventInclude,
      });
    });

    if (dto.blocks !== undefined && result) {
      this.notifyScheduledPeople(result, churchId, userId, existing.blocks);
    }

    return this.mapEvent(result!);
  }

  // ── deleteEvent ───────────────────────────────────────────────────────────

  async deleteEvent(churchId: string, userId: string, eventId: string) {
    if (!userId) throw new ForbiddenException("Usuário não autenticado.");
    const member = await this.prisma.churchMember.findFirst({
      where: { churchId, userId, status: "ACTIVE" },
      select: { role: true, extraPermissions: true },
    });
    if (!member) throw new ForbiddenException("Você não é membro ativo desta igreja.");
    if (
      !["OWNER", "ADMIN"].includes(member.role) &&
      !this.readPermission(member.extraPermissions, "canDeleteEvent")
    ) {
      throw new ForbiddenException("Você não tem permissão para excluir eventos.");
    }

    // Escala, estatísticas e visitantes saem em cascata; repertórios ficam sem evento.
    const { count } = await this.prisma.event.deleteMany({ where: { id: eventId, churchId } });
    if (!count) throw new NotFoundException("Evento não encontrado.");
    return { ok: true };
  }

  // ── getMyAssignments (sem alteração) ──────────────────────────────────────

  async getMyAssignments(churchId: string, userId: string) {
    if (!userId) throw new ForbiddenException("Usuário não autenticado.");
    await this.assertChurchMemberActive(churchId, userId);

    const myMinistryLinks = await this.prisma.ministryMember.findMany({
      where: { userId, ministry: { churchId } },
      select: {
        ministryId: true,
        roleName: true,
        ministry: { select: { name: true, color: true, icon: true } },
      },
    });
    const myMinistryIds = myMinistryLinks.map((m) => m.ministryId);
    const ministryRoleMap = new Map(myMinistryLinks.map((m) => [m.ministryId, m.roleName]));

    const events = await this.prisma.event.findMany({
      where: { churchId },
      orderBy: [{ dateLabel: "asc" }],
      include: {
        ministries: {
          select: {
            ministryId: true,
            ministry: { select: { id: true, name: true, color: true, icon: true } },
          },
        },
      },
    });

    const existingAssignments = await this.prisma.eventAssignment.findMany({
      where: { userId, event: { churchId } },
      select: { eventId: true, status: true, notes: true, roleName: true, id: true },
    });
    const assignmentMap = new Map(existingAssignments.map((a) => [a.eventId, a]));

    const result: any[] = [];

    for (const event of events) {
      const eventMinistryIds = event.ministries.map((m) => m.ministryId);
      const matchedMinistryId = myMinistryIds.find((id) => eventMinistryIds.includes(id));
      const roleFromBlocks = findUserInBlocks(event.blocks, userId);

      if (!matchedMinistryId && !roleFromBlocks) continue;

      const roleName =
        roleFromBlocks ||
        ministryRoleMap.get(matchedMinistryId!) ||
        "Participante";

      const ministry = matchedMinistryId
        ? event.ministries.find((m) => m.ministryId === matchedMinistryId)?.ministry
        : null;

      const assignment = assignmentMap.get(event.id);

      result.push({
        eventId: event.id,
        assignmentId: assignment?.id ?? null,
        event: {
          id: event.id,
          title: event.title,
          dateLabel: event.dateLabel,
          timeLabel: event.timeLabel,
          location: event.location,
          coverImageUrl: event.coverImageUrl,
        },
        roleName,
        source: roleFromBlocks ? "block" : "ministry",
        ministry: ministry ?? null,
        status: assignment?.status ?? "PENDING",
        notes: assignment?.notes ?? null,
      });
    }

    return result;
  }

  // ── confirmAssignment (sem alteração) ─────────────────────────────────────

  // Responsáveis = quem criou o evento, admins/donos da igreja e líderes
  // (função com "líder", "coordenador" ou "responsável") dos ministérios da pessoa.
  private notifyAssignmentResponse(
    churchId: string,
    eventId: string,
    actorUserId: string,
    roleName: string,
    status: "CONFIRMED" | "DECLINED",
    previousStatus: string | null,
    ministryIds: string[],
    notes?: string,
  ): void {
    (async () => {
      const [event, actor, admins, ministryLeaders] = await Promise.all([
        this.prisma.event.findFirst({
          where: { id: eventId, churchId },
          select: { title: true, dateLabel: true, timeLabel: true, createdById: true },
        }),
        this.prisma.user.findUnique({ where: { id: actorUserId }, select: { name: true } }),
        this.prisma.churchMember.findMany({
          where: { churchId, status: "ACTIVE", role: { in: ["OWNER", "ADMIN"] } },
          select: { userId: true },
        }),
        ministryIds.length
          ? this.prisma.ministryMember.findMany({
              where: { ministryId: { in: ministryIds } },
              select: { userId: true, roleName: true },
            })
          : Promise.resolve([] as { userId: string; roleName: string }[]),
      ]);
      if (!event) return;

      const leaderRx = /l[ií]der|coordenad|respons/i;
      const recipients = new Set<string>();
      if (event.createdById) recipients.add(event.createdById);
      admins.forEach((a) => recipients.add(a.userId));
      ministryLeaders
        .filter((m) => leaderRx.test(m.roleName || ""))
        .forEach((m) => recipients.add(m.userId));
      recipients.delete(actorUserId);
      if (!recipients.size) return;

      const who = actor?.name?.trim() || "Um membro";
      const when = [formatDateLabelBR(event.dateLabel), event.timeLabel]
        .filter(Boolean)
        .join(" às ");
      const title =
        status === "DECLINED"
          ? previousStatus === "CONFIRMED"
            ? `${who} não poderá mais participar`
            : `${who} recusou a escala`
          : `${who} confirmou presença`;
      const parts = [`${event.title}${when ? ` · ${when}` : ""}`, `Função: ${roleName}`];
      if (notes?.trim()) parts.push(`Motivo: ${notes.trim()}`);

      await Promise.all(
        [...recipients].map((userId) =>
          this.notifications.createOne({
            userId,
            churchId,
            type: "SCHEDULE",
            title,
            body: parts.join("\n"),
            refType: "event",
            refId: eventId,
          }),
        ),
      );
    })().catch((err) =>
      console.error("[EventsService] notifyAssignmentResponse =>", err?.message),
    );
  }

  async confirmAssignment(
    churchId: string,
    userId: string,
    eventId: string,
    dto: { status: "CONFIRMED" | "DECLINED"; notes?: string },
  ) {
    if (!userId) throw new ForbiddenException("Usuário não autenticado.");
    await this.assertChurchMemberActive(churchId, userId);

    if (!["CONFIRMED", "DECLINED"].includes(dto.status)) {
      throw new BadRequestException('Status deve ser "CONFIRMED" ou "DECLINED".');
    }

    const event = await this.prisma.event.findFirst({
      where: { id: eventId, churchId },
      select: { id: true, blocks: true, ministries: { select: { ministryId: true } } },
    });
    if (!event) throw new NotFoundException("Evento não encontrado.");

    const eventMinistryIds = event.ministries.map((m) => m.ministryId);
    const userMinistries = await this.prisma.ministryMember.findMany({
      where: { userId, ministryId: { in: eventMinistryIds } },
      select: { ministryId: true, roleName: true },
    });

    const roleFromBlocks = findUserInBlocks(event.blocks, userId);
    const roleFromMinistry = userMinistries[0]?.roleName ?? null;
    const roleName = roleFromBlocks || roleFromMinistry;

    if (!roleName) {
      throw new ForbiddenException("Você não está escalado para este evento.");
    }

    const member = await this.prisma.member.findFirst({
      where: { churchId, userId },
      select: { id: true },
    });

    // Quem ainda não tem cadastro no rol (Member) recebe um agora: a escala exige.
    const memberId =
      member?.id ??
      (await (async () => {
        const user = await this.prisma.user.findUnique({
          where: { id: userId },
          select: { name: true, email: true, phone: true, photoUrl: true },
        });
        const created = await this.prisma.member.create({
          data: {
            churchId,
            userId,
            fullName: user?.name?.trim() || user?.email || "Membro",
            phone: user?.phone ?? null,
            photoUrl: user?.photoUrl ?? null,
          },
          select: { id: true },
        });
        return created.id;
      })());

    const previous = await this.prisma.eventAssignment.findUnique({
      where: { eventId_memberId: { eventId, memberId } },
      select: { status: true },
    });

    const upserted = await this.prisma.eventAssignment.upsert({
      where: { eventId_memberId: { eventId, memberId } },
      create: {
        eventId,
        memberId,
        userId,
        roleName,
        status: dto.status,
        notes: dto.notes ? String(dto.notes).trim() : null,
      },
      update: {
        status: dto.status,
        notes: dto.notes ? String(dto.notes).trim() : null,
      },
    });

    // Avisa os responsáveis quando alguém recusa ou muda a resposta.
    if (dto.status === "DECLINED" || (previous && previous.status !== dto.status)) {
      this.notifyAssignmentResponse(
        churchId,
        eventId,
        userId,
        roleName,
        dto.status,
        previous?.status ?? null,
        userMinistries.map((m) => m.ministryId),
        dto.notes,
      );
    }

    return {
      assignmentId: upserted.id,
      eventId,
      status: upserted.status,
      roleName: upserted.roleName,
      notes: upserted.notes,
    };
  }

  // ── Estatísticas pós-evento ──────────────────────────────────────────────

  async getEventStatistics(churchId: string, userId: string, eventId: string) {
    await this.assertStatisticsPermission(churchId, userId, "view");

    const event = await this.prisma.event.findFirst({
      where: { id: eventId, churchId },
      select: { id: true, title: true, dateLabel: true },
    });
    if (!event) throw new NotFoundException("Evento não encontrado.");

    const report = await this.prisma.eventReport.findUnique({
      where: { eventId },
      include: { visitors: { orderBy: { createdAt: "asc" } } },
    });

    return { event, report };
  }

  async upsertEventStatistics(
    churchId: string,
    userId: string,
    eventId: string,
    dto: UpsertEventStatisticsDto,
  ) {
    await this.assertStatisticsPermission(churchId, userId, "manage");
    await this.getPastEventOrThrow(churchId, eventId);

    const membersCount = Number(dto.membersCount || 0);
    const visitorsCount = Number(dto.visitorsCount || 0);
    const childrenCount = Number(dto.childrenCount || 0);
    const decisionsCount = Number(dto.decisionsCount || 0);
    const followUpCount = Number(dto.followUpCount || 0);
    const totalAttendance = membersCount + visitorsCount + childrenCount;
    const visitors = Array.isArray(dto.visitors) ? dto.visitors : [];

    if (visitors.length > visitorsCount) {
      throw new BadRequestException(
        "A quantidade de visitantes identificados não pode superar o total de visitantes.",
      );
    }

    const visitorData = visitors.map((visitor) => {
      const name = String(visitor.name || "").trim();
      if (!name) throw new BadRequestException("Informe o nome de cada visitante cadastrado.");
      const wantsContact = visitor.wantsContact === true;
      return {
        name,
        phone: toStringOrNull(visitor.phone),
        email: toStringOrNull(visitor.email),
        neighborhood: toStringOrNull(visitor.neighborhood),
        howKnewChurch: toStringOrNull(visitor.howKnewChurch),
        firstVisit: visitor.firstVisit === true,
        wantsContact,
        followUpStatus: wantsContact
          ? visitor.followUpStatus || "PENDING"
          : "NOT_REQUESTED",
        notes: toStringOrNull(visitor.notes),
      };
    });

    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.eventReport.findUnique({
        where: { eventId },
        select: { id: true },
      });

      const report = existing
        ? await tx.eventReport.update({
            where: { eventId },
            data: {
              membersCount,
              visitorsCount,
              childrenCount,
              decisionsCount,
              followUpCount,
              totalAttendance,
              notes: toStringOrNull(dto.notes),
              updatedById: userId,
            },
          })
        : await tx.eventReport.create({
            data: {
              eventId,
              churchId,
              membersCount,
              visitorsCount,
              childrenCount,
              decisionsCount,
              followUpCount,
              totalAttendance,
              notes: toStringOrNull(dto.notes),
              createdById: userId,
              updatedById: userId,
            },
          });

      await tx.eventVisitor.deleteMany({ where: { reportId: report.id } });
      if (visitorData.length) {
        await tx.eventVisitor.createMany({
          data: visitorData.map((visitor) => ({ ...visitor, reportId: report.id })) as any,
        });
      }
    });

    return this.getEventStatistics(churchId, userId, eventId);
  }

  async getStatisticsSummary(churchId: string, userId: string) {
    await this.assertStatisticsPermission(churchId, userId, "view");

    const reports = await this.prisma.eventReport.findMany({
      where: { churchId },
      orderBy: { event: { dateLabel: "desc" } },
      include: {
        event: { select: { id: true, title: true, dateLabel: true } },
        visitors: {
          where: { wantsContact: true },
          select: { id: true, followUpStatus: true },
        },
      },
    });

    const totals = reports.reduce(
      (acc, report) => ({
        attendance: acc.attendance + report.totalAttendance,
        members: acc.members + report.membersCount,
        visitors: acc.visitors + report.visitorsCount,
        children: acc.children + report.childrenCount,
        decisions: acc.decisions + report.decisionsCount,
        followUps: acc.followUps + report.followUpCount,
      }),
      { attendance: 0, members: 0, visitors: 0, children: 0, decisions: 0, followUps: 0 },
    );

    const pendingContacts = reports.reduce(
      (count, report) =>
        count + report.visitors.filter((v) => v.followUpStatus === "PENDING").length,
      0,
    );

    return {
      reportsCount: reports.length,
      totals,
      averageAttendance: reports.length
        ? Math.round(totals.attendance / reports.length)
        : 0,
      visitorPercentage: totals.attendance
        ? Number(((totals.visitors / totals.attendance) * 100).toFixed(1))
        : 0,
      pendingContacts,
      events: reports.map((report) => ({
        event: report.event,
        totalAttendance: report.totalAttendance,
        membersCount: report.membersCount,
        visitorsCount: report.visitorsCount,
        childrenCount: report.childrenCount,
        decisionsCount: report.decisionsCount,
        followUpCount: report.followUpCount,
      })),
    };
  }

  async getStatisticsDashboard(
    churchId: string,
    userId: string,
    requestedMonth?: string,
  ) {
    await this.assertStatisticsPermission(churchId, userId, "view");

    const now = new Date();
    const fallbackMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const month = String(requestedMonth || fallbackMonth).trim();

    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      throw new BadRequestException("Mês inválido. Use o formato AAAA-MM.");
    }

    const [yearText, monthText] = month.split("-");
    const year = Number(yearText);
    const monthNumber = Number(monthText);
    const lastDay = new Date(year, monthNumber, 0).getDate();
    const startDate = `${month}-01`;
    const endDate = `${month}-${String(lastDay).padStart(2, "0")}`;

    const previousDate = new Date(year, monthNumber - 2, 1);
    const previousMonth = `${previousDate.getFullYear()}-${String(
      previousDate.getMonth() + 1,
    ).padStart(2, "0")}`;
    const previousLastDay = new Date(
      previousDate.getFullYear(),
      previousDate.getMonth() + 1,
      0,
    ).getDate();

    const reportInclude = {
      event: {
        select: {
          id: true,
          title: true,
          dateLabel: true,
          timeLabel: true,
          location: true,
        },
      },
      visitors: {
        orderBy: { name: "asc" as const },
        select: {
          id: true,
          name: true,
          phone: true,
          email: true,
          neighborhood: true,
          howKnewChurch: true,
          firstVisit: true,
          wantsContact: true,
          followUpStatus: true,
          notes: true,
          createdAt: true,
        },
      },
    };

    const [reports, previousReports] = await Promise.all([
      this.prisma.eventReport.findMany({
        where: {
          churchId,
          event: { dateLabel: { gte: startDate, lte: endDate } },
        },
        include: reportInclude,
        orderBy: { event: { dateLabel: "asc" } },
      }),
      this.prisma.eventReport.findMany({
        where: {
          churchId,
          event: {
            dateLabel: {
              gte: `${previousMonth}-01`,
              lte: `${previousMonth}-${String(previousLastDay).padStart(2, "0")}`,
            },
          },
        },
        select: {
          totalAttendance: true,
          visitorsCount: true,
          decisionsCount: true,
        },
      }),
    ]);

    const totals = reports.reduce(
      (acc, report) => {
        acc.attendance += report.totalAttendance;
        acc.members += report.membersCount;
        acc.visitors += report.visitorsCount;
        acc.children += report.childrenCount;
        acc.decisions += report.decisionsCount;
        acc.followUps += report.followUpCount;
        acc.identifiedVisitors += report.visitors.length;
        return acc;
      },
      {
        attendance: 0,
        members: 0,
        visitors: 0,
        children: 0,
        decisions: 0,
        followUps: 0,
        identifiedVisitors: 0,
      },
    );

    const previousTotals = previousReports.reduce(
      (acc, report) => {
        acc.attendance += report.totalAttendance;
        acc.visitors += report.visitorsCount;
        acc.decisions += report.decisionsCount;
        return acc;
      },
      { attendance: 0, visitors: 0, decisions: 0 },
    );

    const percentage = (part: number, total: number) =>
      total ? Number(((part / total) * 100).toFixed(1)) : 0;

    const growth = (current: number, previous: number) => {
      if (!previous) return current > 0 ? 100 : 0;
      return Number((((current - previous) / previous) * 100).toFixed(1));
    };

    const allVisitors = reports.flatMap((report) =>
      report.visitors.map((visitor) => ({
        ...visitor,
        event: report.event,
      })),
    );

    const visitorsWithPhone = allVisitors.filter((visitor) =>
      Boolean(String(visitor.phone || "").replace(/\D/g, "")),
    );
    const pendingContacts = allVisitors.filter(
      (visitor) =>
        visitor.wantsContact && visitor.followUpStatus === "PENDING",
    );
    const firstVisits = allVisitors.filter((visitor) => visitor.firstVisit);

    const bestEvent = reports.reduce<any>((best, report) => {
      if (!best || report.totalAttendance > best.totalAttendance) return report;
      return best;
    }, null);

    return {
      month,
      previousMonth,
      period: { startDate, endDate },
      reportsCount: reports.length,
      totals,
      indicators: {
        averageAttendance: reports.length
          ? Math.round(totals.attendance / reports.length)
          : 0,
        visitorPercentage: percentage(totals.visitors, totals.attendance),
        decisionPercentage: percentage(totals.decisions, totals.visitors),
        identificationPercentage: percentage(
          totals.identifiedVisitors,
          totals.visitors,
        ),
        attendanceGrowth: growth(totals.attendance, previousTotals.attendance),
        visitorGrowth: growth(totals.visitors, previousTotals.visitors),
        firstVisits: firstVisits.length,
        visitorsWithPhone: visitorsWithPhone.length,
        pendingContacts: pendingContacts.length,
      },
      previousTotals,
      bestEvent: bestEvent
        ? {
            event: bestEvent.event,
            totalAttendance: bestEvent.totalAttendance,
            visitorsCount: bestEvent.visitorsCount,
          }
        : null,
      events: reports.map((report) => ({
        event: report.event,
        totalAttendance: report.totalAttendance,
        membersCount: report.membersCount,
        visitorsCount: report.visitorsCount,
        childrenCount: report.childrenCount,
        decisionsCount: report.decisionsCount,
        followUpCount: report.followUpCount,
        identifiedVisitors: report.visitors.length,
      })),
      visitors: allVisitors,
    };
  }
}
