import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { CreateMinistryDto } from "./dto/create-ministry.dto";
import { UpdateMinistryDto } from "./dto/update-ministry.dto";
import { ChurchMemberStatus, ChurchRole } from "@prisma/client";

function prismaIsUniqueError(e: any) {
  return e?.code === "P2002";
}

@Injectable()
export class MinistriesService {
  constructor(private prisma: PrismaService) { }

  // ---- helpers de auth/papel (padrão do projeto) ----
  private getReqUserId(req: any) {
    return req?.userId ?? req?.user?.id ?? null;
  }

  private async assertActiveMember(churchId: string, userId: string) {
    const m = await this.prisma.churchMember.findUnique({
      where: { churchId_userId: { churchId, userId } },
      select: { role: true, status: true },
    });

    if (!m || m.status !== ChurchMemberStatus.ACTIVE) {
      throw new ForbiddenException("Você não é membro ativo desta igreja.");
    }
    return m;
  }

  private async assertManager(churchId: string, userId: string) {
    const m = await this.assertActiveMember(churchId, userId);

    const allowed = new Set<ChurchRole>([
      ChurchRole.OWNER,
      ChurchRole.ADMIN,
      ChurchRole.LEADER,
    ]);

    if (!allowed.has(m.role)) {
      throw new ForbiddenException("Sem permissão para gerenciar ministérios.");
    }
    return m;
  }

  private async assertAdminOnly(churchId: string, userId: string) {
    const m = await this.assertActiveMember(churchId, userId);

    const allowed = new Set<ChurchRole>([
      ChurchRole.OWNER,
      ChurchRole.ADMIN,
    ]);

    if (!allowed.has(m.role)) {
      throw new ForbiddenException("Apenas OWNER/ADMIN pode executar esta ação.");
    }
    return m;
  }

  // ---- normalização de payload ----
  private normalizeMembersInput(members: { userId: string; role: string }[] | undefined) {
    const arr = Array.isArray(members) ? members : [];
    const map = new Map<string, { userId: string; role: string }>();

    for (const it of arr) {
      const userId = String(it?.userId || "").trim();
      const role = String(it?.role || "").trim();
      if (!userId) continue;
      if (!role) continue;
      map.set(userId, { userId, role });
    }
    return Array.from(map.values());
  }

  private async assertUsersBelongToChurch(churchId: string, userIds: string[]) {
    if (userIds.length === 0) return;

    const found = await this.prisma.churchMember.findMany({
      where: {
        churchId,
        userId: { in: userIds },
        status: ChurchMemberStatus.ACTIVE,
      },
      select: { userId: true },
    });

    const ok = new Set(found.map((x) => x.userId));
    const missing = userIds.filter((id) => !ok.has(id));
    if (missing.length) {
      throw new BadRequestException(
        `Usuários não pertencem (ativos) à igreja: ${missing.join(", ")}`
      );
    }
  }

  // ---- queries/retornos (formato do front) ----
  private async getMinistryOrThrow(churchId: string, id: string) {
    const ministry = await this.prisma.ministry.findFirst({
      where: { id, churchId },
      include: {
        members: {
          include: {
            user: { select: { id: true, name: true, email: true, photoUrl: true } },
          },
          orderBy: { createdAt: "asc" },
        },
      },
    });

    if (!ministry) throw new NotFoundException("Ministério não encontrado.");
    return ministry;
  }

  private toMinistryDetail(ministry: any) {
    return {
      id: ministry.id,
      churchId: ministry.churchId,
      name: ministry.name,
      description: ministry.description,
      color: ministry.color,
      icon: ministry.icon,
      templateKey: ministry.templateKey,
      customTypeLabel: ministry.customTypeLabel,
      createdAt: ministry.createdAt,
      updatedAt: ministry.updatedAt,
      members: (ministry.members || []).map((m: any) => ({
        userId: m.userId,
        userName: m.user?.name ?? "Sem nome",
        role: m.roleName,
      })),
    };
  }

  // ---- CRUD ----
  async list(req: any, churchId: string, q?: string, take?: number, cursor?: string) {
    const userId = this.getReqUserId(req);
    if (!userId) throw new ForbiddenException("Não autenticado.");

    await this.assertActiveMember(churchId, userId);

    const safeTake = Math.max(1, Math.min(Number(take || 20), 50));
    const term = (q || "").trim();

    const items = await this.prisma.ministry.findMany({
      where: {
        churchId,
        ...(term
          ? { name: { contains: term, mode: "insensitive" } }
          : {}),
      },
      orderBy: { createdAt: "desc" },
      take: safeTake,
      ...(cursor
        ? { cursor: { id: cursor }, skip: 1 }
        : {}),
      select: {
        id: true,
        churchId: true,
        name: true,
        description: true,
        color: true,
        icon: true,
        templateKey: true,
        customTypeLabel: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { members: true } },
      },
    });

    const nextCursor = items.length === safeTake ? items[items.length - 1].id : null;

    return {
      items: items.map((m: any) => ({
        ...m,
        membersCount: m._count?.members ?? 0,
        _count: undefined,
      })),
      nextCursor,
    };
  }

  async get(req: any, churchId: string, id: string) {
    const userId = this.getReqUserId(req);
    if (!userId) throw new ForbiddenException("Não autenticado.");

    await this.assertActiveMember(churchId, userId);

    const ministry = await this.getMinistryOrThrow(churchId, id);
    return this.toMinistryDetail(ministry);
  }

  async create(req: any, churchId: string, dto: CreateMinistryDto) {
    const userId = this.getReqUserId(req);
    if (!userId) throw new ForbiddenException("Não autenticado.");

    await this.assertManager(churchId, userId);

    const name = String(dto?.name || "").trim();
    if (!name) throw new BadRequestException("Informe o nome do ministério.");

    const members = this.normalizeMembersInput(dto?.members);
    await this.assertUsersBelongToChurch(churchId, members.map((m) => m.userId));

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const ministry = await tx.ministry.create({
          data: {
            churchId,
            name,
            description: dto.description?.trim?.() || null,
            color: String(dto.color || "").trim(),
            icon: dto.icon?.trim?.() || null,
            templateKey: dto.templateKey?.trim?.() || null,
            customTypeLabel: dto.customTypeLabel?.trim?.() || null,
          },
        });

        if (members.length) {
          await tx.ministryMember.createMany({
            data: members.map((m) => ({
              ministryId: ministry.id,
              userId: m.userId,
              roleName: m.role,
            })),
          });
        }

        return ministry;
      });

      const full = await this.getMinistryOrThrow(churchId, created.id);
      return this.toMinistryDetail(full);
    } catch (e: any) {
      if (prismaIsUniqueError(e)) {
        throw new ConflictException("Já existe um ministério com este nome nesta igreja.");
      }
      throw e;
    }
  }

  async update(req: any, churchId: string, id: string, dto: UpdateMinistryDto) {
    const userId = this.getReqUserId(req);
    if (!userId) throw new ForbiddenException("Não autenticado.");

    await this.assertManager(churchId, userId);

    // garante que existe e pertence à igreja
    await this.getMinistryOrThrow(churchId, id);

    const hasMembersField = Object.prototype.hasOwnProperty.call(dto, "members");
    const members = hasMembersField ? this.normalizeMembersInput(dto?.members as any) : null;

    if (members) {
      await this.assertUsersBelongToChurch(churchId, members.map((m) => m.userId));
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.ministry.update({
          where: { id },
          data: {
            ...(dto.name !== undefined ? { name: String(dto.name || "").trim() } : {}),
            ...(dto.description !== undefined
              ? { description: dto.description?.trim?.() || null }
              : {}),
            ...(dto.color !== undefined ? { color: String(dto.color || "").trim() } : {}),
            ...(dto.icon !== undefined ? { icon: dto.icon?.trim?.() || null } : {}),
            ...(dto.templateKey !== undefined ? { templateKey: dto.templateKey?.trim?.() || null } : {}),
            ...(dto.customTypeLabel !== undefined
              ? { customTypeLabel: dto.customTypeLabel?.trim?.() || null }
              : {}),
          },
        });

        // sync membros somente se o campo vier no payload
        if (members) {
          const current = await tx.ministryMember.findMany({
            where: { ministryId: id },
            select: { userId: true, roleName: true },
          });

          const currentMap = new Map(current.map((c) => [c.userId, c.roleName]));
          const nextMap = new Map(members.map((m) => [m.userId, m.role]));

          const toDelete = current.filter((c) => !nextMap.has(c.userId)).map((c) => c.userId);
          const toCreate = members.filter((m) => !currentMap.has(m.userId));
          const toUpdate = members.filter((m) => currentMap.has(m.userId) && currentMap.get(m.userId) !== m.role);

          if (toDelete.length) {
            await tx.ministryMember.deleteMany({
              where: { ministryId: id, userId: { in: toDelete } },
            });
          }

          if (toCreate.length) {
            await tx.ministryMember.createMany({
              data: toCreate.map((m) => ({
                ministryId: id,
                userId: m.userId,
                roleName: m.role,
              })),
            });
          }

          for (const u of toUpdate) {
            await tx.ministryMember.update({
              where: { ministryId_userId: { ministryId: id, userId: u.userId } },
              data: { roleName: u.role },
            });
          }
        }
      });

      const full = await this.getMinistryOrThrow(churchId, id);
      return this.toMinistryDetail(full);
    } catch (e: any) {
      if (prismaIsUniqueError(e)) {
        throw new ConflictException("Já existe um ministério com este nome nesta igreja.");
      }
      throw e;
    }
  }

  async remove(req: any, churchId: string, id: string) {
    const userId = this.getReqUserId(req);
    if (!userId) throw new ForbiddenException("Não autenticado.");

    // delete mais restrito (OWNER/ADMIN)
    await this.assertAdminOnly(churchId, userId);

    await this.getMinistryOrThrow(churchId, id);

    await this.prisma.ministry.delete({ where: { id } });
    return { ok: true };
  }


  async listMembers(churchId: string, userId: string, ministryId: string) {
    if (!userId) throw new ForbiddenException("Não autenticado.");

    await this.assertActiveMember(churchId, userId);

    const ministry = await this.prisma.ministry.findFirst({
      where: { id: ministryId, churchId },
      select: { id: true, name: true },
    });
    if (!ministry) throw new NotFoundException("Ministério não encontrado.");

    const links = await this.prisma.ministryMember.findMany({
      where: { ministryId },
      select: {
        roleName: true,
        user: { select: { id: true, name: true, email: true, photoUrl: true } },
      },
      orderBy: { createdAt: "asc" },
    });

    return {
      ministryId,
      ministryName: ministry.name,
      items: links.map((x) => ({
        userId: x.user.id,
        name: x.user.name,
        email: x.user.email,
        photoUrl: x.user.photoUrl,
        roleName: x.roleName,
      })),
    };
  }
}