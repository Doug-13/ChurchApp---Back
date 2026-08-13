import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  ChurchMemberStatus,
  ChurchRole,
  RepertoireStatus,
  RepertoireVisibility,
  RepertoireSongStatus,
} from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { CreateRepertoireDto } from "./dto/create-repertoire.dto";
import { UpdateRepertoireDto } from "./dto/update-repertoire.dto";
import { CreateRepertoireSongDto } from "./dto/create-repertoire-song.dto";
import { UpdateRepertoireSongDto } from "./dto/update-repertoire-song.dto";
import { CreateRepertoireLinkDto } from "./dto/create-repertoire-link.dto";

@Injectable()
export class RepertoiresService {
  constructor(private readonly prisma: PrismaService) {}

  private async assertActiveMember(churchId: string, userId: string) {
    if (!userId) {
      throw new ForbiddenException("Não autenticado.");
    }

    const member = await this.prisma.churchMember.findUnique({
      where: {
        churchId_userId: {
          churchId,
          userId,
        },
      },
      select: {
        role: true,
        status: true,
      },
    });

    if (!member || member.status !== ChurchMemberStatus.ACTIVE) {
      throw new ForbiddenException("Você não é membro ativo desta igreja.");
    }

    return member;
  }

  private async assertManager(churchId: string, userId: string) {
    const churchMember = await this.assertActiveMember(churchId, userId);
    const details = await this.prisma.churchMember.findUnique({
      where: { churchId_userId: { churchId, userId } },
      select: { extraPermissions: true },
    });
    const permissions = (details?.extraPermissions || {}) as Record<string, boolean>;
    if (churchMember.role !== ChurchRole.OWNER && permissions.canManageRepertoires !== true) {
      throw new ForbiddenException("Sem permissão para gerenciar repertórios.");
    }

    return churchMember;
  }

  private async getUserMemberId(churchId: string, userId: string) {
    const member = await this.prisma.member.findFirst({
      where: {
        churchId,
        userId,
        status: "ACTIVE",
      },
      select: {
        id: true,
      },
    });

    return member?.id ?? null;
  }

  private async getUserMinistryIds(churchId: string, userId: string) {
    const ministries = await this.prisma.ministryMember.findMany({
      where: {
        userId,
        ministry: {
          churchId,
        },
      },
      select: {
        ministryId: true,
      },
    });

    return ministries.map((item) => item.ministryId);
  }

  private async assertMinistryBelongsToChurch(
    churchId: string,
    ministryId?: string | null,
  ) {
    if (!ministryId) return;

    const ministry = await this.prisma.ministry.findFirst({
      where: {
        id: ministryId,
        churchId,
      },
      select: {
        id: true,
      },
    });

    if (!ministry) {
      throw new BadRequestException("Ministério não encontrado nesta igreja.");
    }
  }

  private async assertEventBelongsToChurch(
    churchId: string,
    eventId?: string | null,
  ) {
    if (!eventId) return;

    const event = await this.prisma.event.findFirst({
      where: {
        id: eventId,
        churchId,
      },
      select: {
        id: true,
      },
    });

    if (!event) {
      throw new BadRequestException("Evento não encontrado nesta igreja.");
    }
  }

  private async assertScheduleBelongsToChurch(
    churchId: string,
    scheduleId?: string | null,
  ) {
    if (!scheduleId) return;

    const schedule = await this.prisma.schedule.findFirst({
      where: {
        id: scheduleId,
        churchId,
      },
      select: {
        id: true,
      },
    });

    if (!schedule) {
      throw new BadRequestException("Escala/ensaio não encontrado nesta igreja.");
    }
  }

  private async assertMemberBelongsToChurch(
    churchId: string,
    memberId?: string | null,
  ) {
    if (!memberId) return;

    const member = await this.prisma.member.findFirst({
      where: {
        id: memberId,
        churchId,
        status: "ACTIVE",
      },
      select: {
        id: true,
      },
    });

    if (!member) {
      throw new BadRequestException("Responsável da música não pertence à igreja.");
    }
  }

  private async assertSongBelongsToChurch(churchId: string, songId?: string | null) {
    if (!songId) return;
    const song = await this.prisma.song.findFirst({ where: { id: songId, churchId, active: true }, select: { id: true } });
    if (!song) throw new BadRequestException("Música não encontrada no catálogo desta igreja.");
  }

  private async assertMinistriesBelongToChurch(
    churchId: string,
    ministryIds: string[],
  ) {
    if (!ministryIds.length) return;

    const ministries = await this.prisma.ministry.findMany({
      where: {
        churchId,
        id: {
          in: ministryIds,
        },
      },
      select: {
        id: true,
      },
    });

    const foundIds = new Set(ministries.map((item) => item.id));
    const missingIds = ministryIds.filter((id) => !foundIds.has(id));

    if (missingIds.length) {
      throw new BadRequestException(
        `Ministérios não encontrados nesta igreja: ${missingIds.join(", ")}`,
      );
    }
  }

  private normalizeMinistryVisibilityIds(
    visibility?: RepertoireVisibility,
    ministryId?: string | null,
    ministryVisibilityIds?: string[],
  ) {
    if (visibility !== RepertoireVisibility.MINISTRY) {
      return [];
    }

    const ids = new Set<string>();

    if (ministryId) {
      ids.add(ministryId);
    }

    for (const id of ministryVisibilityIds || []) {
      const value = String(id || "").trim();
      if (value) ids.add(value);
    }

    return Array.from(ids);
  }

  private async buildVisibilityWhere(churchId: string, userId: string) {
    const ministryIds = await this.getUserMinistryIds(churchId, userId);
    const memberId = await this.getUserMemberId(churchId, userId);

    const OR: any[] = [
      {
        visibility: RepertoireVisibility.ALL,
      },
      {
        visibility: RepertoireVisibility.PRIVATE,
        createdById: userId,
      },
    ];

    if (ministryIds.length > 0) {
      OR.push({
        visibility: RepertoireVisibility.MINISTRY,
        visibleToMinistries: {
          some: {
            ministryId: {
              in: ministryIds,
            },
          },
        },
      });
    }

    if (memberId) {
      OR.push({
        allowAssignedMembers: true,
        event: {
          assignments: {
            some: {
              memberId,
            },
          },
        },
      });

      OR.push({
        allowAssignedMembers: true,
        schedule: {
          assignments: {
            some: {
              memberId,
            },
          },
        },
      });
    }

    return {
      churchId,
      OR,
    };
  }

  private getRepertoireInclude() {
    return {
      ministry: true,
      event: true,
      schedule: true,
      createdBy: {
        select: {
          id: true,
          name: true,
          email: true,
          photoUrl: true,
        },
      },
      visibleToMinistries: {
        include: {
          ministry: true,
        },
      },
      songs: {
        orderBy: {
          order: "asc" as const,
        },
        include: {
          song: true,
          leadMember: true,
          links: true,
        },
      },
    };
  }

  private async assertCanViewRepertoire(
    churchId: string,
    userId: string,
    repertoireId: string,
  ) {
    await this.assertActiveMember(churchId, userId);

    const visibilityWhere = await this.buildVisibilityWhere(churchId, userId);

    const repertoire = await this.prisma.repertoire.findFirst({
      where: {
        id: repertoireId,
        ...visibilityWhere,
      },
      include: this.getRepertoireInclude(),
    });

    if (!repertoire) {
      throw new NotFoundException("Repertório não encontrado ou sem permissão.");
    }

    return repertoire;
  }

  private async assertCanEditRepertoire(
    churchId: string,
    userId: string,
    repertoireId: string,
  ) {
    await this.assertManager(churchId, userId);

    const repertoire = await this.prisma.repertoire.findFirst({
      where: {
        id: repertoireId,
        churchId,
      },
      select: {
        id: true,
        createdById: true,
        ministryId: true,
      },
    });

    if (!repertoire) {
      throw new NotFoundException("Repertório não encontrado.");
    }

    return repertoire;
  }

  async list(
    churchId: string,
    userId: string,
    params: {
      q?: string;
      ministryId?: string;
      eventId?: string;
      scheduleId?: string;
      take?: number;
      cursor?: string;
    },
  ) {
    await this.assertActiveMember(churchId, userId);

    const safeTake = Math.max(1, Math.min(Number(params.take || 20), 50));
    const visibilityWhere = await this.buildVisibilityWhere(churchId, userId);

    const term = String(params.q || "").trim();

    const items = await this.prisma.repertoire.findMany({
      where: {
        ...visibilityWhere,
        ...(term
          ? {
              title: {
                contains: term,
                mode: "insensitive",
              },
            }
          : {}),
        ...(params.ministryId ? { ministryId: params.ministryId } : {}),
        ...(params.eventId ? { eventId: params.eventId } : {}),
        ...(params.scheduleId ? { scheduleId: params.scheduleId } : {}),
      },
      include: {
        ministry: true,
        event: true,
        schedule: true,
        createdBy: {
          select: {
            id: true,
            name: true,
            email: true,
            photoUrl: true,
          },
        },
        visibleToMinistries: {
          include: {
            ministry: true,
          },
        },
        _count: {
          select: {
            songs: true,
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
      take: safeTake,
      ...(params.cursor
        ? {
            cursor: {
              id: params.cursor,
            },
            skip: 1,
          }
        : {}),
    });

    const nextCursor =
      items.length === safeTake ? items[items.length - 1].id : null;

    return {
      items: items.map((item: any) => ({
        ...item,
        songsCount: item._count?.songs || 0,
        _count: undefined,
      })),
      nextCursor,
    };
  }

  async getOne(churchId: string, userId: string, id: string) {
    return this.assertCanViewRepertoire(churchId, userId, id);
  }

  async create(
    churchId: string,
    userId: string,
    dto: CreateRepertoireDto,
  ) {
    await this.assertManager(churchId, userId);

    const title = String(dto.title || "").trim();

    if (!title) {
      throw new BadRequestException("Informe o nome do repertório.");
    }

    const visibility = dto.visibility || RepertoireVisibility.PRIVATE;
    const status = dto.status || RepertoireStatus.DRAFT;

    await this.assertMinistryBelongsToChurch(churchId, dto.ministryId);
    await this.assertEventBelongsToChurch(churchId, dto.eventId);
    await this.assertScheduleBelongsToChurch(churchId, dto.scheduleId);

    const ministryVisibilityIds = this.normalizeMinistryVisibilityIds(
      visibility,
      dto.ministryId,
      dto.ministryVisibilityIds,
    );

    if (visibility === RepertoireVisibility.MINISTRY) {
      if (!ministryVisibilityIds.length) {
        throw new BadRequestException(
          "Informe pelo menos um ministério para visibilidade por ministério.",
        );
      }

      await this.assertMinistriesBelongToChurch(
        churchId,
        ministryVisibilityIds,
      );
    }

    for (const song of dto.songs || []) {
      await this.assertMemberBelongsToChurch(churchId, song.leadMemberId);
      await this.assertSongBelongsToChurch(churchId, song.songId);
    }

    const created = await this.prisma.repertoire.create({
      data: {
        churchId,
        title,
        description: dto.description?.trim?.() || null,
        status,
        visibility,
        ministryId: dto.ministryId || null,
        eventId: dto.eventId || null,
        scheduleId: dto.scheduleId || null,
        createdById: userId,
        allowAssignedMembers: dto.allowAssignedMembers ?? true,
        showInEventDetails: dto.showInEventDetails ?? false,

        visibleToMinistries:
          ministryVisibilityIds.length > 0
            ? {
                create: ministryVisibilityIds.map((ministryId) => ({
                  ministryId,
                })),
              }
            : undefined,

        songs:
          dto.songs && dto.songs.length > 0
            ? {
                create: dto.songs.map((song, index) => ({
                  order: song.order ?? index + 1,
                  songId: song.songId || null,
                  title: String(song.title || "").trim(),
                  artist: song.artist?.trim?.() || null,
                  tone: song.tone?.trim?.() || null,
                  notes: song.notes?.trim?.() || null,
                  leadMemberId: song.leadMemberId || null,
                  status: song.status || RepertoireSongStatus.CONFIRMED,
                  links:
                    song.links && song.links.length > 0
                      ? {
                          create: song.links.map((link) => ({
                            label: link.label?.trim?.() || null,
                            url: String(link.url || "").trim(),
                          })),
                        }
                      : undefined,
                })),
              }
            : undefined,
      },
      include: this.getRepertoireInclude(),
    });

    return created;
  }

  async update(
    churchId: string,
    userId: string,
    id: string,
    dto: UpdateRepertoireDto,
  ) {
    await this.assertCanEditRepertoire(churchId, userId, id);

    await this.assertMinistryBelongsToChurch(churchId, dto.ministryId);
    await this.assertEventBelongsToChurch(churchId, dto.eventId);
    await this.assertScheduleBelongsToChurch(churchId, dto.scheduleId);

    const current = await this.prisma.repertoire.findFirst({
      where: {
        id,
        churchId,
      },
      select: {
        visibility: true,
        ministryId: true,
      },
    });

    if (!current) {
      throw new NotFoundException("Repertório não encontrado.");
    }

    const nextVisibility = dto.visibility ?? current.visibility;
    const nextMinistryId =
      dto.ministryId !== undefined ? dto.ministryId : current.ministryId;

    const hasMinistryVisibilityIds =
      Object.prototype.hasOwnProperty.call(dto, "ministryVisibilityIds");

    const ministryVisibilityIds = hasMinistryVisibilityIds
      ? this.normalizeMinistryVisibilityIds(
          nextVisibility,
          nextMinistryId,
          dto.ministryVisibilityIds || [],
        )
      : [];

    if (nextVisibility === RepertoireVisibility.MINISTRY) {
      if (hasMinistryVisibilityIds && !ministryVisibilityIds.length) {
        throw new BadRequestException(
          "Informe pelo menos um ministério para visibilidade por ministério.",
        );
      }

      if (ministryVisibilityIds.length) {
        await this.assertMinistriesBelongToChurch(
          churchId,
          ministryVisibilityIds,
        );
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.repertoire.update({
        where: {
          id,
        },
        data: {
          ...(dto.title !== undefined
            ? {
                title: String(dto.title || "").trim(),
              }
            : {}),
          ...(dto.description !== undefined
            ? {
                description: dto.description?.trim?.() || null,
              }
            : {}),
          ...(dto.status !== undefined
            ? {
                status: dto.status,
              }
            : {}),
          ...(dto.visibility !== undefined
            ? {
                visibility: dto.visibility,
              }
            : {}),
          ...(dto.ministryId !== undefined
            ? {
                ministryId: dto.ministryId || null,
              }
            : {}),
          ...(dto.eventId !== undefined
            ? {
                eventId: dto.eventId || null,
              }
            : {}),
          ...(dto.scheduleId !== undefined
            ? {
                scheduleId: dto.scheduleId || null,
              }
            : {}),
          ...(dto.allowAssignedMembers !== undefined
            ? {
                allowAssignedMembers: dto.allowAssignedMembers,
              }
            : {}),
          ...(dto.showInEventDetails !== undefined
            ? { showInEventDetails: dto.showInEventDetails }
            : {}),
        },
      });

      if (hasMinistryVisibilityIds) {
        await tx.repertoireMinistryVisibility.deleteMany({
          where: {
            repertoireId: id,
          },
        });

        if (
          nextVisibility === RepertoireVisibility.MINISTRY &&
          ministryVisibilityIds.length > 0
        ) {
          await tx.repertoireMinistryVisibility.createMany({
            data: ministryVisibilityIds.map((ministryId) => ({
              repertoireId: id,
              ministryId,
            })),
          });
        }
      }

      if (
        dto.visibility !== undefined &&
        dto.visibility !== RepertoireVisibility.MINISTRY
      ) {
        await tx.repertoireMinistryVisibility.deleteMany({
          where: {
            repertoireId: id,
          },
        });
      }
    });

    return this.prisma.repertoire.findFirst({
      where: {
        id,
        churchId,
      },
      include: this.getRepertoireInclude(),
    });
  }

  async remove(churchId: string, userId: string, id: string) {
    await this.assertCanEditRepertoire(churchId, userId, id);

    await this.prisma.repertoire.delete({
      where: {
        id,
      },
    });

    return {
      ok: true,
    };
  }

  async addSong(
    churchId: string,
    userId: string,
    repertoireId: string,
    dto: CreateRepertoireSongDto,
  ) {
    await this.assertCanEditRepertoire(churchId, userId, repertoireId);
    await this.assertMemberBelongsToChurch(churchId, dto.leadMemberId);
    await this.assertSongBelongsToChurch(churchId, dto.songId);

    const title = String(dto.title || "").trim();

    if (!title) {
      throw new BadRequestException("Informe o nome da música.");
    }

    const lastSong = await this.prisma.repertoireSong.findFirst({
      where: {
        repertoireId,
      },
      orderBy: {
        order: "desc",
      },
      select: {
        order: true,
      },
    });

    const order = dto.order ?? (lastSong?.order || 0) + 1;

    const song = await this.prisma.repertoireSong.create({
      data: {
        repertoireId,
        songId: dto.songId || null,
        order,
        title,
        artist: dto.artist?.trim?.() || null,
        tone: dto.tone?.trim?.() || null,
        notes: dto.notes?.trim?.() || null,
        leadMemberId: dto.leadMemberId || null,
        status: dto.status || RepertoireSongStatus.CONFIRMED,
        links:
          dto.links && dto.links.length > 0
            ? {
                create: dto.links.map((link) => ({
                  label: link.label?.trim?.() || null,
                  url: String(link.url || "").trim(),
                })),
              }
            : undefined,
      },
      include: {
        leadMember: true,
        links: true,
      },
    });

    return song;
  }

  async updateSong(
    churchId: string,
    userId: string,
    repertoireId: string,
    songId: string,
    dto: UpdateRepertoireSongDto,
  ) {
    await this.assertCanEditRepertoire(churchId, userId, repertoireId);
    await this.assertMemberBelongsToChurch(churchId, dto.leadMemberId);
    await this.assertSongBelongsToChurch(churchId, dto.songId);

    const song = await this.prisma.repertoireSong.findFirst({
      where: {
        id: songId,
        repertoireId,
      },
      select: {
        id: true,
      },
    });

    if (!song) {
      throw new NotFoundException("Música não encontrada neste repertório.");
    }

    return this.prisma.repertoireSong.update({
      where: {
        id: songId,
      },
      data: {
        ...(dto.songId !== undefined ? { songId: dto.songId || null } : {}),
        ...(dto.order !== undefined
          ? {
              order: dto.order,
            }
          : {}),
        ...(dto.title !== undefined
          ? {
              title: String(dto.title || "").trim(),
            }
          : {}),
        ...(dto.artist !== undefined
          ? {
              artist: dto.artist?.trim?.() || null,
            }
          : {}),
        ...(dto.tone !== undefined
          ? {
              tone: dto.tone?.trim?.() || null,
            }
          : {}),
        ...(dto.notes !== undefined
          ? {
              notes: dto.notes?.trim?.() || null,
            }
          : {}),
        ...(dto.leadMemberId !== undefined
          ? {
              leadMemberId: dto.leadMemberId || null,
            }
          : {}),
        ...(dto.status !== undefined
          ? {
              status: dto.status,
            }
          : {}),
      },
      include: {
        leadMember: true,
        links: true,
      },
    });
  }

  async removeSong(
    churchId: string,
    userId: string,
    repertoireId: string,
    songId: string,
  ) {
    await this.assertCanEditRepertoire(churchId, userId, repertoireId);

    const song = await this.prisma.repertoireSong.findFirst({
      where: {
        id: songId,
        repertoireId,
      },
      select: {
        id: true,
      },
    });

    if (!song) {
      throw new NotFoundException("Música não encontrada neste repertório.");
    }

    await this.prisma.repertoireSong.delete({
      where: {
        id: songId,
      },
    });

    return {
      ok: true,
    };
  }

  async addSongLink(
    churchId: string,
    userId: string,
    repertoireId: string,
    songId: string,
    dto: CreateRepertoireLinkDto,
  ) {
    await this.assertCanEditRepertoire(churchId, userId, repertoireId);

    const song = await this.prisma.repertoireSong.findFirst({
      where: {
        id: songId,
        repertoireId,
      },
      select: {
        id: true,
      },
    });

    if (!song) {
      throw new NotFoundException("Música não encontrada neste repertório.");
    }

    const url = String(dto.url || "").trim();

    if (!url) {
      throw new BadRequestException("Informe o link da música.");
    }

    return this.prisma.repertoireSongLink.create({
      data: {
        songId,
        label: dto.label?.trim?.() || null,
        url,
      },
    });
  }

  async removeSongLink(
    churchId: string,
    userId: string,
    repertoireId: string,
    songId: string,
    linkId: string,
  ) {
    await this.assertCanEditRepertoire(churchId, userId, repertoireId);

    const link = await this.prisma.repertoireSongLink.findFirst({
      where: {
        id: linkId,
        songId,
        song: {
          repertoireId,
        },
      },
      select: {
        id: true,
      },
    });

    if (!link) {
      throw new NotFoundException("Link não encontrado nesta música.");
    }

    await this.prisma.repertoireSongLink.delete({
      where: {
        id: linkId,
      },
    });

    return {
      ok: true,
    };
  }
}
