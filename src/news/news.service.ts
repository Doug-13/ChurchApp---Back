// src/news/news.service.ts
// Alterações em relação à versão anterior:
//   - Injeção de NotificationsService
//   - Chamada a notifyNewsCreated() no final do método create()
//   - Resto do arquivo idêntico ao original

import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { NotificationsService } from "../notifications/notifications.service";  
import { CreateNewsDto } from "./dto/create-news.dto";
import { UpdateNewsDto } from "./dto/update-news.dto";

const ALLOWED_TYPES = [
  "GENERAL",
  "URGENT",
  "IMPORTANT",
  "WARNING",
  "INFO",
  "EVENT",
  "SOCIAL_ACTION",
  "MEETING",
  "LEADERSHIP",
  "PRAYER",
  "WORSHIP",
  "SCALE",
  "TRAINING",
  "CHILDREN",
  "YOUTH",
  "WOMEN",
  "MEN",
  "FINANCE",
  "VOLUNTEERS",
];

const LEGACY_TYPE_MAP: Record<string, string> = {
  Aviso: "GENERAL",
  Evento: "EVENT",
  "Ação social": "SOCIAL_ACTION",
};

const DEV = process.env.NODE_ENV !== "production";

type RequestUser = {
  id?: string;
  sub?: string;
  userId?: string;
  firebaseUid?: string;
  email?: string;
  activeChurchId?: string;
  churchId?: string;
};

@Injectable()
export class NewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService, // ← NOVO
  ) {}

  // ── Helpers privados (sem alteração) ──────────────────────────────────────

  private normalizeString(value: unknown): string {
    if (typeof value !== "string") return "";
    return value.trim();
  }

  private normalizeNullableString(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    const cleanValue = this.normalizeString(value);
    return cleanValue || null;
  }

  private normalizeType(value: unknown): string {
    const cleanValue = this.normalizeString(value);
    if (!cleanValue) return "GENERAL";
    if (LEGACY_TYPE_MAP[cleanValue]) return LEGACY_TYPE_MAP[cleanValue];
    const upperValue = cleanValue.toUpperCase();
    if (ALLOWED_TYPES.includes(upperValue)) return upperValue;
    return "GENERAL";
  }

  private normalizeDate(value: unknown): Date | null {
    if (value === null || value === undefined || value === "") return null;
    const date = new Date(String(value));
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException("Data de expiração inválida.");
    }
    return date;
  }

  private getUserId(user?: RequestUser): string | null {
    return user?.id || user?.userId || user?.sub || user?.firebaseUid || null;
  }

  private async resolveCurrentUser(user?: RequestUser) {
    const userId = this.getUserId(user);

    if (!userId && !user?.email) return null;

    const orFilters: Prisma.UserWhereInput[] = [];
    if (userId) {
      orFilters.push({ id: userId });
      orFilters.push({ firebaseUid: userId });
    }
    if (user?.email) {
      orFilters.push({ email: user.email });
    }
    if (!orFilters.length) return null;

    return this.prisma.user.findFirst({
      where: { OR: orFilters },
      select: {
        id: true,
        name: true,
        email: true,
        activeChurchId: true,
        memberships: {
          select: { churchId: true, role: true, status: true },
        },
      },
    });
  }

  private async resolveChurchId(
    params: {
      churchId?: string;
      bodyChurchId?: string;
      queryChurchId?: string;
    },
    currentUser: Awaited<ReturnType<NewsService["resolveCurrentUser"]>>,
    user?: RequestUser,
  ): Promise<string | null> {
    if (params.churchId) return params.churchId;
    if (params.bodyChurchId) return params.bodyChurchId;
    if (params.queryChurchId) return params.queryChurchId;
    if (user?.activeChurchId) return user.activeChurchId;
    if (user?.churchId) return user.churchId;
    if (currentUser?.activeChurchId) return currentUser.activeChurchId;

    const activeMembership = currentUser?.memberships?.find(
      (m) => m.status === "ACTIVE",
    );
    if (activeMembership?.churchId) return activeMembership.churchId;

    return null;
  }

  private canManageNews(
    currentUser: Awaited<ReturnType<NewsService["resolveCurrentUser"]>>,
    churchId: string,
  ): boolean {
    if (!currentUser || !churchId) return false;

    const membership = currentUser.memberships?.find(
      (item) => item.churchId === churchId && item.status === "ACTIVE",
    );

    if (!membership) return false;
    return ["OWNER", "ADMIN", "LEADER"].includes(membership.role);
  }

  private async getUserMinistryIds(
    userId: string,
    churchId: string,
  ): Promise<string[]> {
    try {
      const rows = await this.prisma.ministryMember.findMany({
        where: { userId, ministry: { churchId } },
        select: { ministryId: true },
      });
      return rows.map((r) => r.ministryId);
    } catch {
      return [];
    }
  }

  private async validateRepertoire(
    churchId: string,
    repertoireId: string | null,
  ): Promise<string | null> {
    if (!repertoireId) return null;

    const repertoire = await this.prisma.repertoire.findFirst({
      where: { id: repertoireId, churchId },
      select: { id: true },
    });

    if (!repertoire) {
      throw new BadRequestException(
        "O repertório selecionado não pertence a esta igreja.",
      );
    }

    return repertoire.id;
  }

  private mapRepertoire(repertoire: any) {
    if (!repertoire) return null;

    return {
      id: repertoire.id,
      churchId: repertoire.churchId,
      title: repertoire.title,
      description: repertoire.description ?? null,
      status: repertoire.status,
      visibility: repertoire.visibility,
      ministryId: repertoire.ministryId ?? null,
      eventId: repertoire.eventId ?? null,
      scheduleId: repertoire.scheduleId ?? null,
      createdById: repertoire.createdById ?? null,
      songsCount:
        repertoire._count?.songs ??
        (Array.isArray(repertoire.songs) ? repertoire.songs.length : 0),
      songs: Array.isArray(repertoire.songs)
        ? repertoire.songs.map((song: any) => ({
            id: song.id,
            order: song.order,
            title: song.title,
            artist: song.artist ?? null,
            tone: song.tone ?? null,
            notes: song.notes ?? null,
            status: song.status,
            leadMemberId: song.leadMemberId ?? null,
            leadMemberName: song.leadMember?.fullName ?? null,
            links: Array.isArray(song.links)
              ? song.links.map((link: any) => ({
                  id: link.id,
                  label: link.label ?? null,
                  url: link.url,
                }))
              : [],
          }))
        : undefined,
    };
  }

  private mapNewsPost(post: any) {
    if (!post) return null;

    return {
      id: post.id,
      churchId: post.churchId,
      title: post.title,
      content: post.content,
      coverUrl: post.coverUrl,
      type: post.type || "GENERAL",
      active: post.active ?? true,
      targetDepartmentId: post.targetDepartmentId ?? null,
      targetDepartmentName: post.targetDepartmentName ?? null,
      expiresAt: post.expiresAt ?? null,
      publishedAt: post.publishedAt,
      createdAt: post.createdAt,
      updatedAt: post.updatedAt,
      createdById: post.createdById,
      createdByName: post.createdBy?.name || null,
      createdByEmail: post.createdBy?.email || null,
      repertoireId: post.repertoireId ?? null,
      repertoire: this.mapRepertoire(post.repertoire),
    };
  }

  // ── Notificação de aviso (NOVO) ───────────────────────────────────────────
  //
  // Regra:
  //   • targetDepartmentId = null → broadcast para toda a igreja (exceto o autor)
  //   • targetDepartmentId = <id> → notifica só membros daquele ministério
  //
  // Chamado de forma assíncrona (fire-and-forget) para não bloquear a resposta.

  private notifyNewsCreated(
    post: {
      id: string;
      title: string;
      type: string;
      targetDepartmentId: string | null;
    },
    churchId: string,
    creatorUserId: string | null,
  ): void {
    const payload = {
      type: "NEWS" as const,
      title: `Novo aviso: ${post.title}`,
      body: undefined as string | undefined,
      refType: "news",
      refId: post.id,
    };

    if (post.targetDepartmentId) {
      // Notifica apenas membros do ministério alvo
      this.prisma.ministryMember
        .findMany({
          where: { ministryId: post.targetDepartmentId },
          select: { userId: true },
        })
        .then((rows) => {
          const userIds = rows
            .map((r) => r.userId)
            .filter((uid) => uid !== creatorUserId);

          return Promise.all(
            userIds.map((userId) =>
              this.notifications.createOne({ userId, churchId, ...payload }),
            ),
          );
        })
        .catch((err) =>
          console.error(
            "[NewsService] notifyNewsCreated (ministry) =>",
            err?.message,
          ),
        );
    } else {
      // Broadcast para toda a igreja
      this.notifications
        .broadcastToChurch(
          churchId,
          payload,
          creatorUserId ? [creatorUserId] : [],
        )
        .catch((err) =>
          console.error(
            "[NewsService] notifyNewsCreated (broadcast) =>",
            err?.message,
          ),
        );
    }
  }

  // ── findAll (sem alteração) ───────────────────────────────────────────────

  async findAll(params: {
    user?: RequestUser;
    churchId?: string;
    q?: string;
    type?: string;
    take?: string | number;
    skip?: string | number;
    includeExpired?: boolean;
  }) {
    const currentUser = await this.resolveCurrentUser(params.user);

    const churchId = await this.resolveChurchId(
      { queryChurchId: params.churchId },
      currentUser,
      params.user,
    );

    if (!churchId) {
      throw new BadRequestException(
        "Não foi possível identificar a igreja ativa.",
      );
    }

    const q = this.normalizeString(params.q);
    const type = this.normalizeString(params.type);
    const takeNumber = Math.min(Number(params.take || 50), 100);
    const skipNumber = Math.max(Number(params.skip || 0), 0);

    const isAdmin =
      currentUser?.memberships?.some(
        (m) =>
          m.churchId === churchId &&
          m.status === "ACTIVE" &&
          ["OWNER", "ADMIN"].includes(m.role),
      ) ?? false;

    const userMinistryIds =
      currentUser && !isAdmin
        ? await this.getUserMinistryIds(currentUser.id, churchId)
        : [];

    const visibilityFilter: Prisma.NewsPostWhereInput | undefined = isAdmin
      ? undefined
      : {
          OR: [
            { targetDepartmentId: null },
            { targetDepartmentId: { in: userMinistryIds } },
            { createdById: currentUser?.id },
          ],
        };

    const now = new Date();
    const expirationFilter: Prisma.NewsPostWhereInput | undefined =
      params.includeExpired
        ? undefined
        : {
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          };

    const where: Prisma.NewsPostWhereInput = {
      churchId,
      active: true,
      ...visibilityFilter,
      ...expirationFilter,
    };

    if (visibilityFilter && expirationFilter) {
      delete (where as any).OR;
      where.AND = [visibilityFilter, expirationFilter];
    }

    if (type && type !== "Todos") {
      where.type = this.normalizeType(type);
    }

    if (q) {
      const textFilter: Prisma.NewsPostWhereInput = {
        OR: [
          { title: { contains: q, mode: "insensitive" } },
          { content: { contains: q, mode: "insensitive" } },
          { targetDepartmentName: { contains: q, mode: "insensitive" } },
        ],
      };

      const existingAnd = Array.isArray(where.AND) ? where.AND : [];
      where.AND = [...existingAnd, textFilter];
      delete where.OR;
    }

    const [items, total] = await Promise.all([
      this.prisma.newsPost.findMany({
        where,
        include: {
          createdBy: { select: { id: true, name: true, email: true } },
          repertoire: {
            include: { _count: { select: { songs: true } } },
          },
        },
        orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
        take: takeNumber,
        skip: skipNumber,
      }),
      this.prisma.newsPost.count({ where }),
    ]);

    return {
      success: true,
      data: items.map((item) => this.mapNewsPost(item)),
      pagination: { total, take: takeNumber, skip: skipNumber },
    };
  }

  // ── findOne (sem alteração) ───────────────────────────────────────────────

  async findOne(params: { id: string; user?: RequestUser; churchId?: string }) {
    const currentUser = await this.resolveCurrentUser(params.user);

    const churchId = await this.resolveChurchId(
      { queryChurchId: params.churchId },
      currentUser,
      params.user,
    );

    if (!churchId) {
      throw new BadRequestException(
        "Não foi possível identificar a igreja ativa.",
      );
    }

    const post = await this.prisma.newsPost.findFirst({
      where: { id: params.id, churchId },
      include: {
        createdBy: { select: { id: true, name: true, email: true } },
        repertoire: {
          include: {
            songs: {
              orderBy: { order: "asc" },
              include: {
                leadMember: { select: { id: true, fullName: true } },
                links: { orderBy: { createdAt: "asc" } },
              },
            },
            _count: { select: { songs: true } },
          },
        },
      },
    });

    if (!post) throw new NotFoundException("Novidade não encontrada.");

    if (post.targetDepartmentId) {
      const isAdmin =
        currentUser?.memberships?.some(
          (m) =>
            m.churchId === churchId &&
            m.status === "ACTIVE" &&
            ["OWNER", "ADMIN"].includes(m.role),
        ) ?? false;

      const isCreator = post.createdById === currentUser?.id;

      if (!isAdmin && !isCreator && currentUser) {
        const ministryIds = await this.getUserMinistryIds(
          currentUser.id,
          churchId,
        );
        const hasAccess = ministryIds.includes(post.targetDepartmentId);
        if (!hasAccess)
          throw new ForbiddenException("Você não tem acesso a este aviso.");
      }
    }

    return { success: true, data: this.mapNewsPost(post) };
  }

  // ── create ── ⚠️ ALTERADO: dispara notificação após salvar ───────────────

  async create(params: { dto: CreateNewsDto; user?: RequestUser }) {
    const currentUser = await this.resolveCurrentUser(params.user);

    const churchId = await this.resolveChurchId(
      { bodyChurchId: params.dto.churchId },
      currentUser,
      params.user,
    );

    if (!churchId) {
      throw new BadRequestException(
        "Não foi possível identificar a igreja ativa.",
      );
    }

    if (!this.canManageNews(currentUser, churchId)) {
      throw new ForbiddenException(
        "Você não tem permissão para criar novidades nesta igreja.",
      );
    }

    const title = this.normalizeString(params.dto.title);
    const content = this.normalizeString(params.dto.content);
    const coverUrl = this.normalizeNullableString(params.dto.coverUrl);
    const type = this.normalizeType(params.dto.type);
    const active = params.dto.active ?? true;
    const targetDepartmentId = this.normalizeNullableString(
      params.dto.targetDepartmentId,
    );
    const targetDepartmentName = this.normalizeNullableString(
      params.dto.targetDepartmentName,
    );
    const expiresAt = this.normalizeDate(params.dto.expiresAt);
    const repertoireId = await this.validateRepertoire(
      churchId,
      this.normalizeNullableString(params.dto.repertoireId),
    );

    if (!title || title.length < 3) {
      throw new BadRequestException(
        "Informe um título com pelo menos 3 caracteres.",
      );
    }
    if (!content || content.length < 3) {
      throw new BadRequestException("Informe o conteúdo da novidade.");
    }

    const now = new Date();

    const created = await this.prisma.newsPost.create({
      data: {
        churchId,
        title,
        content,
        coverUrl,
        type,
        active,
        targetDepartmentId,
        targetDepartmentName,
        expiresAt,
        repertoireId,
        publishedAt: now,
        createdById: currentUser?.id || null,
      },
      include: {
        createdBy: { select: { id: true, name: true, email: true } },
        repertoire: {
          include: { _count: { select: { songs: true } } },
        },
      },
    });

    // ── Dispara notificações (fire-and-forget, não bloqueia a resposta) ──
    if (active) {
      this.notifyNewsCreated(
        {
          id: created.id,
          title: created.title,
          type: created.type,
          targetDepartmentId: created.targetDepartmentId,
        },
        churchId,
        currentUser?.id ?? null,
      );
    }

    return {
      success: true,
      message: "Novidade criada com sucesso.",
      data: this.mapNewsPost(created),
    };
  }

  // ── update (sem alteração) ────────────────────────────────────────────────

  async update(params: {
    id: string;
    dto: UpdateNewsDto;
    user?: RequestUser;
    churchId?: string;
  }) {
    const currentUser = await this.resolveCurrentUser(params.user);

    const churchId = await this.resolveChurchId(
      { churchId: params.churchId, bodyChurchId: params.dto.churchId },
      currentUser,
      params.user,
    );

    if (!churchId) {
      throw new BadRequestException(
        "Não foi possível identificar a igreja ativa.",
      );
    }

    if (!this.canManageNews(currentUser, churchId)) {
      throw new ForbiddenException(
        "Você não tem permissão para editar novidades nesta igreja.",
      );
    }

    const existingPost = await this.prisma.newsPost.findFirst({
      where: { id: params.id, churchId },
    });

    if (!existingPost) throw new NotFoundException("Novidade não encontrada.");

    const title =
      params.dto.title !== undefined
        ? this.normalizeString(params.dto.title)
        : existingPost.title;

    const content =
      params.dto.content !== undefined
        ? this.normalizeString(params.dto.content)
        : existingPost.content;

    const coverUrl =
      params.dto.coverUrl !== undefined
        ? this.normalizeNullableString(params.dto.coverUrl)
        : existingPost.coverUrl;

    const type =
      params.dto.type !== undefined
        ? this.normalizeType(params.dto.type)
        : existingPost.type;

    const active =
      params.dto.active !== undefined ? params.dto.active : existingPost.active;

    const targetDepartmentId =
      params.dto.targetDepartmentId !== undefined
        ? this.normalizeNullableString(params.dto.targetDepartmentId)
        : existingPost.targetDepartmentId;

    const targetDepartmentName =
      params.dto.targetDepartmentName !== undefined
        ? this.normalizeNullableString(params.dto.targetDepartmentName)
        : existingPost.targetDepartmentName;

    const expiresAt =
      params.dto.expiresAt !== undefined
        ? this.normalizeDate(params.dto.expiresAt)
        : existingPost.expiresAt;

    const repertoireId =
      params.dto.repertoireId !== undefined
        ? await this.validateRepertoire(
            churchId,
            this.normalizeNullableString(params.dto.repertoireId),
          )
        : existingPost.repertoireId;

    if (!title || title.length < 3) {
      throw new BadRequestException(
        "Informe um título com pelo menos 3 caracteres.",
      );
    }
    if (!content || content.length < 3) {
      throw new BadRequestException("Informe o conteúdo da novidade.");
    }

    const updated = await this.prisma.newsPost.update({
      where: { id: existingPost.id },
      data: {
        title,
        content,
        coverUrl,
        type,
        active,
        targetDepartmentId,
        targetDepartmentName,
        expiresAt,
        repertoireId,
        updatedAt: new Date(),
      },
      include: {
        createdBy: { select: { id: true, name: true, email: true } },
        repertoire: {
          include: { _count: { select: { songs: true } } },
        },
      },
    });

    return {
      success: true,
      message: "Novidade atualizada com sucesso.",
      data: this.mapNewsPost(updated),
    };
  }

  // ── remove (sem alteração) ────────────────────────────────────────────────

  async remove(params: { id: string; user?: RequestUser; churchId?: string }) {
    const currentUser = await this.resolveCurrentUser(params.user);

    const churchId = await this.resolveChurchId(
      { queryChurchId: params.churchId },
      currentUser,
      params.user,
    );

    if (!churchId) {
      throw new BadRequestException(
        "Não foi possível identificar a igreja ativa.",
      );
    }

    if (!this.canManageNews(currentUser, churchId)) {
      throw new ForbiddenException(
        "Você não tem permissão para excluir novidades nesta igreja.",
      );
    }

    const existingPost = await this.prisma.newsPost.findFirst({
      where: { id: params.id, churchId },
    });

    if (!existingPost) throw new NotFoundException("Novidade não encontrada.");

    await this.prisma.newsPost.delete({ where: { id: existingPost.id } });

    return { success: true, message: "Novidade excluída com sucesso." };
  }
}
