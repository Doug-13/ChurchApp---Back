import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import type { CreateEventDto } from "./dto/create-event.dto";
import type { UpdateEventDto } from "./dto/update-event.dto";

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
  return s; // se vier diferente, salva como veio (ou você pode bloquear)
}

function toStringOrNull(v: any) {
  const s = String(v ?? "").trim();
  return s ? s : null;
}

function uniqStrings(arr: any) {
  return Array.from(new Set((Array.isArray(arr) ? arr : []).map((x) => String(x)).filter(Boolean)));
}

@Injectable()
export class EventsService {
  constructor(private prisma: PrismaService) { }

  private async assertChurchMemberActive(churchId: string, userId: string) {
    const member = await this.prisma.churchMember.findFirst({
      where: { churchId, userId, status: "ACTIVE" },
      select: { id: true, role: true, status: true },
    });
    if (!member) throw new ForbiddenException("Você não é membro ativo desta igreja.");
    return member;
  }

  private async assertMinistriesBelongToChurch(churchId: string, ministryIds: string[]) {
    if (ministryIds.length === 0) return [];

    const found = await this.prisma.ministry.findMany({
      where: { id: { in: ministryIds }, churchId },
      select: { id: true, name: true, color: true, icon: true, description: true },
    });

    if (found.length !== ministryIds.length) {
      throw new ForbiddenException("Um ou mais ministérios não pertencem a esta igreja.");
    }

    return found;
  }

  /**
   * ✅ Garante que todos os userIds em excludedUserIds pertencem a PELO MENOS
   * um dos ministérios selecionados do evento (evita excluir alguém “de fora”).
   */
  private async assertExcludedUsersBelongToSelectedMinistries(
    churchId: string,
    ministryIds: string[],
    excludedUserIds: string[]
  ) {
    if (excludedUserIds.length === 0) return;

    // garante ministries na igreja
    await this.assertMinistriesBelongToChurch(churchId, ministryIds);

    const links = await this.prisma.ministryMember.findMany({
      where: {
        ministryId: { in: ministryIds },
        userId: { in: excludedUserIds },
      },
      select: { userId: true },
      distinct: ["userId"],
    });

    if (links.length !== excludedUserIds.length) {
      throw new ForbiddenException(
        "Há pessoas excluídas que não pertencem aos ministérios selecionados."
      );
    }
  }

  async createEvent(churchId: string, userId: string, dto: CreateEventDto) {
    if (!userId) throw new ForbiddenException("Usuário não autenticado.");
    await this.assertChurchMemberActive(churchId, userId);

    const title = String(dto?.title || "").trim();
    if (!title) throw new ForbiddenException("Título é obrigatório.");

    const ministriesInput = Array.isArray(dto?.ministries) ? dto.ministries : [];
    const ministryIds = uniqStrings(ministriesInput.map((m) => m?.id));

    if (ministryIds.length === 0) throw new ForbiddenException("Selecione pelo menos 1 ministério.");

    // valida se os ministérios são da igreja
    await this.assertMinistriesBelongToChurch(churchId, ministryIds);

    // ✅ NOVO: excluídos do evento
    const excludedUserIds = uniqStrings(dto?.excludedUserIds);
    await this.assertExcludedUsersBelongToSelectedMinistries(churchId, ministryIds, excludedUserIds);

    const dataToSave = {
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

      // ✅ NOVO
      excludedUserIds,

      createdById: userId,

      ministries: {
        create: ministryIds.map((ministryId) => ({ ministryId })),
      },
    };

    // eslint-disable-next-line no-console
    console.log("✅ PRISMA EVENT CREATE dataToSave =>", JSON.stringify(dataToSave, null, 2));

    const created = await this.prisma.event.create({
      data: dataToSave,
      include: {
        ministries: { include: { ministry: true } },
      },
    });

    return {
      id: created.id,
      churchId: created.churchId,
      title: created.title,
      description: created.description,
      dateLabel: created.dateLabel,
      timeLabel: created.timeLabel,
      location: created.location,
      coverImageUrl: created.coverImageUrl,
      galleryUrls: created.galleryUrls,
      blocks: created.blocks,
      visibility: created.visibility,

      // ✅ NOVO
      excludedUserIds: created.excludedUserIds,

      createdById: created.createdById,
      createdAt: created.createdAt,
      updatedAt: created.updatedAt,

      ministries: created.ministries.map((x) => ({
        id: x.ministry.id,
        name: x.ministry.name,
        color: x.ministry.color,
        icon: x.ministry.icon,
        description: x.ministry.description,
      })),
    };
  }

  async getEvent(churchId: string, userId: string, eventId: string) {
    if (!userId) throw new ForbiddenException("Usuário não autenticado.");
    await this.assertChurchMemberActive(churchId, userId);

    const ev = await this.prisma.event.findFirst({
      where: {
        id: eventId,
        churchId,
        OR: [{ excludedUserIds: { isEmpty: true } }, { NOT: { excludedUserIds: { has: userId } } }],
      },
      include: {
        ministries: { include: { ministry: true } },
      },
    });

    if (!ev) throw new NotFoundException("Evento não encontrado.");

    // ✅ valida visibilidade
    const userMinistryIds = await this.getUserMinistryIdsInChurch(churchId, userId);
    const canSee = this.canUserSeeEvent(userId, userMinistryIds, ev.visibility);
    if (!canSee) throw new ForbiddenException("Você não tem permissão para ver este evento.");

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
      ministries: ev.ministries.map((x) => ({
        id: x.ministry.id,
        name: x.ministry.name,
        color: x.ministry.color,
        icon: x.ministry.icon,
        description: x.ministry.description,
      })),
    };
  }


  async listEvents(churchId: string, userId: string) {
    if (!userId) throw new ForbiddenException("Usuário não autenticado.");
    await this.assertChurchMemberActive(churchId, userId);

    // 1) ministérios do usuário (1 query)
    const userMinistryIds = await this.getUserMinistryIdsInChurch(churchId, userId);

    // 2) busca eventos com filtro base (church + excluded)
    const rows = await this.prisma.event.findMany({
      where: {
        churchId,
        OR: [{ excludedUserIds: { isEmpty: true } }, { NOT: { excludedUserIds: { has: userId } } }],
      },
      orderBy: [{ dateLabel: "asc" }, { createdAt: "desc" }],
      include: {
        ministries: { include: { ministry: true } },
      },
    });

    // 3) filtra por visibilidade
    const visibleRows = rows.filter((ev) => this.canUserSeeEvent(userId, userMinistryIds, ev.visibility));

    return visibleRows.map((ev) => ({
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
      ministries: ev.ministries.map((x) => ({
        id: x.ministry.id,
        name: x.ministry.name,
        color: x.ministry.color,
        icon: x.ministry.icon,
        description: x.ministry.description,
      })),
    }));
  }


  private normalizeVisibility(raw: any): { mode: "all" | "ministries"; ministryIds: string[] } {
    // Se não veio nada, trata como "all"
    if (!raw || typeof raw !== "object") return { mode: "all", ministryIds: [] };

    const mode = raw?.mode === "ministries" ? "ministries" : "all";

    const mins = Array.isArray(raw?.ministries) ? raw.ministries : [];
    const ministryIds = uniqStrings(mins.map((m: any) => m?.id));

    return { mode, ministryIds };
  }

  private async getUserMinistryIdsInChurch(churchId: string, userId: string): Promise<string[]> {
    const rows = await this.prisma.ministryMember.findMany({
      where: {
        userId,
        ministry: { churchId }, // depende do seu schema; ajuste se necessário
      },
      select: { ministryId: true },
    });

    return rows.map((r) => r.ministryId);
  }

  private canUserSeeEvent(
    userId: string,
    userMinistryIds: string[],
    evVisibility: any
  ): boolean {
    const v = this.normalizeVisibility(evVisibility);

    if (v.mode === "all") return true;

    // mode === "ministries"
    if (!v.ministryIds.length) return false;

    const userSet = new Set(userMinistryIds);
    return v.ministryIds.some((id) => userSet.has(id));
  }


  async updateEvent(churchId: string, userId: string, eventId: string, dto: UpdateEventDto) {
    if (!userId) throw new ForbiddenException("Usuário não autenticado.");
    await this.assertChurchMemberActive(churchId, userId);

    const existing = await this.prisma.event.findFirst({
      where: { id: eventId, churchId },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException("Evento não encontrado.");

    const ministriesInput = Array.isArray(dto?.ministries) ? dto.ministries : null;
    const ministryIds = ministriesInput ? uniqStrings(ministriesInput.map((m) => m?.id)) : null;

    if (ministryIds && ministryIds.length === 0) {
      throw new ForbiddenException("Selecione pelo menos 1 ministério.");
    }
    if (ministryIds) {
      await this.assertMinistriesBelongToChurch(churchId, ministryIds);
    }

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
    };

    // ✅ NOVO: excludedUserIds (valida contra os ministérios do evento)
    if (dto.excludedUserIds !== undefined) {
      const excluded = uniqStrings(dto.excludedUserIds);

      // se o PATCH não mandou ministries, usa as atuais do evento
      const effectiveMinistryIds =
        ministryIds ??
        (
          await this.prisma.eventMinistry.findMany({
            where: { eventId },
            select: { ministryId: true },
          })
        ).map((x) => x.ministryId);

      await this.assertExcludedUsersBelongToSelectedMinistries(churchId, effectiveMinistryIds, excluded);

      dataToSave.excludedUserIds = excluded;
    }

    // eslint-disable-next-line no-console
    console.log("✅ PRISMA EVENT UPDATE dataToSave =>", JSON.stringify(dataToSave, null, 2));

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.event.update({
        where: { id: eventId },
        data: dataToSave,
      });

      if (ministryIds) {
        await tx.eventMinistry.deleteMany({ where: { eventId } });
        await tx.eventMinistry.createMany({
          data: ministryIds.map((ministryId) => ({ eventId, ministryId })),
          skipDuplicates: true,
        });
      }

      const full = await tx.event.findFirst({
        where: { id: eventId, churchId },
        include: { ministries: { include: { ministry: true } } },
      });

      return full!;
    });

    return {
      id: result.id,
      churchId: result.churchId,
      title: result.title,
      description: result.description,
      dateLabel: result.dateLabel,
      timeLabel: result.timeLabel,
      location: result.location,
      coverImageUrl: result.coverImageUrl,
      galleryUrls: result.galleryUrls,
      blocks: result.blocks,
      visibility: result.visibility,

      // ✅ NOVO
      excludedUserIds: result.excludedUserIds,

      createdById: result.createdById,
      createdAt: result.createdAt,
      updatedAt: result.updatedAt,
      ministries: result.ministries.map((x) => ({
        id: x.ministry.id,
        name: x.ministry.name,
        color: x.ministry.color,
        icon: x.ministry.icon,
        description: x.ministry.description,
      })),
    };
  }
}