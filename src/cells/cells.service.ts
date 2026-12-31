import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { isMinor } from "../people/people.rules";
import { CreateCellDto } from "./dto/create-cell.dto";
import { UpdateCellDto } from "./dto/update-cell.dto";
import { CreateCellMeetingDto } from "./dto/create-cell-meeting.dto";

type Role = "OWNER" | "ADMIN" | "LEADER" | "MEMBER";
type Status = "PENDING" | "ACTIVE" | "BLOCKED";

@Injectable()
export class CellsService {
  constructor(private prisma: PrismaService) {}

  // ===========================================================================
  // Helpers: segurança / membership
  // ===========================================================================
  private async requireMembership(userId: string, churchId: string) {
    const membership = await this.prisma.churchMember.findUnique({
      where: { churchId_userId: { churchId, userId } },
      select: {
        id: true,
        role: true,
        status: true,
        churchId: true,
        userId: true,
      },
    });

    if (!membership)
      throw new ForbiddenException("Você não pertence a esta igreja.");
    if (membership.status !== ("ACTIVE" as Status)) {
      throw new ForbiddenException(
        "Acesso não permitido (membro pendente ou bloqueado).",
      );
    }
    return membership;
  }

  private requireManageRole(role: Role) {
    if (!["OWNER", "ADMIN", "LEADER"].includes(role)) {
      throw new ForbiddenException("Permissão insuficiente.");
    }
  }

  // ✅ resolve SEMPRE a partir de User.id (padronizado)
  // - garante que o user pertence à igreja (ChurchMember ACTIVE)
  // - garante que exista Member(churchId,userId) (cria se não existir)
  private async resolveMemberIdFromUserIdOrThrow(
    userIdOrMemberId: string,
    churchId: string,
  ) {
    const rawId = String(userIdOrMemberId || "").trim();

    if (!rawId) {
      throw new BadRequestException("userId inválido.");
    }

    // 1) Primeiro tenta resolver como Member.id
    const existingMemberById = await this.prisma.member.findFirst({
      where: {
        id: rawId,
        churchId,
      },
      select: {
        id: true,
        userId: true,
        status: true,
      },
    });

    if (existingMemberById) {
      if (existingMemberById.status !== "ACTIVE") {
        throw new BadRequestException(
          "Membro está pendente ou bloqueado na igreja.",
        );
      }

      // Se o Member tiver userId, valida também o vínculo ChurchMember quando existir
      if (existingMemberById.userId) {
        const cm = await this.prisma.churchMember.findUnique({
          where: {
            churchId_userId: {
              churchId,
              userId: existingMemberById.userId,
            },
          },
          select: {
            status: true,
          },
        });

        if (cm && cm.status !== "ACTIVE") {
          throw new BadRequestException(
            "Usuário está pendente ou bloqueado na igreja.",
          );
        }
      }

      return existingMemberById.id;
    }

    // 2) Se não encontrou como Member.id, tenta resolver como User.id
    const cm = await this.prisma.churchMember.findUnique({
      where: {
        churchId_userId: {
          churchId,
          userId: rawId,
        },
      },
      select: {
        status: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            photoUrl: true,
          },
        },
      },
    });

    if (!cm) {
      throw new BadRequestException("Usuário não pertence a esta igreja.");
    }

    if (cm.status !== "ACTIVE") {
      throw new BadRequestException(
        "Usuário está pendente ou bloqueado na igreja.",
      );
    }

    const existing = await this.prisma.member.findFirst({
      where: {
        churchId,
        userId: rawId,
      },
      select: {
        id: true,
      },
    });

    if (existing) {
      return existing.id;
    }

    const fullName = cm.user?.name || cm.user?.email || "Membro";

    const created = await this.prisma.member.create({
      data: {
        churchId,
        userId: rawId,
        fullName,
        phone: null,
        photoUrl: cm.user?.photoUrl ?? null,
        status: "ACTIVE",
      },
      select: {
        id: true,
      },
    });

    return created.id;
  }

  private async ensureMemberInCell(cellId: string, memberId: string) {
    try {
      await this.prisma.cellMember.create({
        data: { cellId, memberId },
        select: { id: true },
      });
    } catch {
      // unique(cellId, memberId) => ok já existe
    }
  }

  private cellSelectList() {
    return {
      id: true,
      churchId: true,
      name: true,
      description: true,
      meetingDay: true,
      meetingTime: true,

      // campos
      type: true,
      city: true,
      neighborhood: true,
      street: true,
      number: true,
      complement: true,
      reference: true,

      // template
      photoUrl: true,
      templateColor: true,
      galleryUrls: true,

      leaderId: true,
      viceLeaderId: true,
      createdAt: true,
      updatedAt: true,

      // ✅ inclui userId + dados do User para o front conseguir mostrar foto do usuário
      leader: {
        select: {
          id: true,
          userId: true,
          fullName: true,
          phone: true,
          photoUrl: true,
          status: true,
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              photoUrl: true,
            },
          },
        },
      },
      viceLeader: {
        select: {
          id: true,
          userId: true,
          fullName: true,
          phone: true,
          photoUrl: true,
          status: true,
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              photoUrl: true,
            },
          },
        },
      },

      _count: { select: { members: true } },
    };
  }

  private normalizeMemberForClient(member: any) {
    if (!member) return null;

    const user = member.user || null;

    return {
      ...member,
      fullName: member.fullName || user?.name || user?.email || "Membro",
      name: member.fullName || user?.name || user?.email || "Membro",
      email: user?.email || member.email || null,
      photoUrl: member.photoUrl || user?.photoUrl || null,
      user: user
        ? {
            id: user.id,
            name: user.name,
            email: user.email,
            photoUrl: user.photoUrl,
          }
        : null,
    };
  }

  // Quem não cuida da célula não vê crianças sem conta nem o contato de quem não tem conta.
  private protectMembers(members: any[], canManage: boolean) {
    return members
      .filter((m) => m && (canManage || m.userId || !isMinor(m.birthday)))
      .map(({ birthday: _birthday, ...m }) =>
        canManage || m.userId ? m : { ...m, phone: null },
      );
  }

  // A igreja toda vê quem lidera, mas não o telefone de quem não tem conta.
  private publicLeader(leader: any) {
    const member = this.normalizeMemberForClient(leader);
    return member && !member.userId ? { ...member, phone: null } : member;
  }

  private async assertAdultLeaders(ids: (string | null | undefined)[]) {
    const leaders = await this.prisma.member.findMany({
      where: { id: { in: ids.filter((id): id is string => !!id) }, userId: null },
      select: { birthday: true },
    });
    if (leaders.some((l) => isMinor(l.birthday))) {
      throw new BadRequestException(
        "Líder e vice precisam ter 18 anos ou mais.",
      );
    }
  }

  private normalizeCellForClient(cell: any) {
    if (!cell) return cell;

    return {
      ...cell,
      membersCount: cell._count?.members ?? cell.membersCount ?? 0,
      leader: this.publicLeader(cell.leader),
      viceLeader: this.publicLeader(cell.viceLeader),
    };
  }

  // ===========================================================================
  // GET /cells?churchId=...&q=...
  // ===========================================================================
  async listCells(userId: string, churchId: string, q?: string) {
    if (!churchId) throw new BadRequestException("churchId é obrigatório.");
    await this.requireMembership(userId, churchId);

    const query = String(q || "").trim();
    const where: any = { churchId };

    if (query) {
      where.OR = [
        { name: { contains: query, mode: "insensitive" } },
        { description: { contains: query, mode: "insensitive" } },
        { meetingDay: { contains: query, mode: "insensitive" } },
        { meetingTime: { contains: query, mode: "insensitive" } },
        { type: { contains: query, mode: "insensitive" } },
        { city: { contains: query, mode: "insensitive" } },
        { neighborhood: { contains: query, mode: "insensitive" } },
        { street: { contains: query, mode: "insensitive" } },
        { number: { contains: query, mode: "insensitive" } },
      ];
    }

    const items = await this.prisma.cell.findMany({
      where,
      orderBy: [{ name: "asc" }],
      select: this.cellSelectList(),
    });

    return items.map((c) => this.normalizeCellForClient(c));
  }

  // ===========================================================================
  // POST /cells
  // ===========================================================================
  async createCell(userId: string, dto: CreateCellDto) {
    const { churchId, name } = dto;
    if (!churchId) throw new BadRequestException("churchId é obrigatório.");

    const membership = await this.requireMembership(userId, churchId);
    this.requireManageRole(membership.role as Role);

    if (!name || String(name).trim().length < 2) {
      throw new BadRequestException(
        "name é obrigatório (mínimo 2 caracteres).",
      );
    }

    // ✅ resolve liderança por User.id → Member.id
    const leaderMemberId = dto.leaderUserId
      ? await this.resolveMemberIdFromUserIdOrThrow(dto.leaderUserId, churchId)
      : null;

    const viceLeaderMemberId = dto.viceLeaderUserId
      ? await this.resolveMemberIdFromUserIdOrThrow(
          dto.viceLeaderUserId,
          churchId,
        )
      : null;

    if (
      leaderMemberId &&
      viceLeaderMemberId &&
      leaderMemberId === viceLeaderMemberId
    ) {
      throw new BadRequestException(
        "Líder e Vice-líder não podem ser a mesma pessoa.",
      );
    }

    await this.assertAdultLeaders([leaderMemberId, viceLeaderMemberId]);

    // template normalize
    const photoUrl = dto.photoUrl ?? null;
    const templateColor = dto.templateColor ?? null;
    const galleryUrls = dto.galleryUrls == null ? [] : dto.galleryUrls;

    const cell = await this.prisma.cell.create({
      data: {
        churchId,
        name: String(name).trim(),
        description: dto.description ?? null,
        meetingDay: dto.meetingDay ?? null,
        meetingTime: dto.meetingTime ?? null,

        type: dto.type ?? null,
        city: dto.city ?? null,
        neighborhood: dto.neighborhood ?? null,
        street: dto.street ?? null,
        number: dto.number ?? null,
        complement: dto.complement ?? null,
        reference: dto.reference ?? null,

        leaderId: leaderMemberId,
        viceLeaderId: viceLeaderMemberId,

        photoUrl,
        templateColor,
        galleryUrls,
      },
      select: this.cellSelectList(),
    });

    if (leaderMemberId) await this.ensureMemberInCell(cell.id, leaderMemberId);
    if (viceLeaderMemberId)
      await this.ensureMemberInCell(cell.id, viceLeaderMemberId);

    return this.normalizeCellForClient(cell);
  }

  // ===========================================================================
  // GET /cells/:id
  // ===========================================================================
  async getCell(userId: string, cellId: string) {
    const cell = await this.prisma.cell.findUnique({
      where: { id: cellId },
      select: {
        ...this.cellSelectList(),
        members: {
          orderBy: { createdAt: "asc" },
          select: {
            createdAt: true,
            member: {
              select: {
                id: true,
                userId: true,
                fullName: true,
                phone: true,
                birthday: true,
                photoUrl: true,
                status: true,
                user: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                    photoUrl: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!cell) throw new NotFoundException("Célula não encontrada.");
    const canManage = await this.canManageCell(userId, cell);

    const normalized = this.normalizeCellForClient(cell);

    return {
      ...normalized,
      members: this.protectMembers(
        cell.members.map((x) => this.normalizeMemberForClient(x.member)),
        canManage,
      ),
    };
  }

  // ===========================================================================
  // PATCH /cells/:id
  // ===========================================================================
  async updateCell(userId: string, cellId: string, dto: UpdateCellDto) {
    const existing = await this.prisma.cell.findUnique({
      where: { id: cellId },
      select: { id: true, churchId: true },
    });
    if (!existing) throw new NotFoundException("Célula não encontrada.");

    const membership = await this.requireMembership(userId, existing.churchId);
    this.requireManageRole(membership.role as Role);

    // ✅ resolve por User.id → Member.id
    const leaderMemberId =
      dto.leaderUserId === undefined
        ? undefined
        : dto.leaderUserId === null
          ? null
          : await this.resolveMemberIdFromUserIdOrThrow(
              dto.leaderUserId,
              existing.churchId,
            );

    const viceLeaderMemberId =
      dto.viceLeaderUserId === undefined
        ? undefined
        : dto.viceLeaderUserId === null
          ? null
          : await this.resolveMemberIdFromUserIdOrThrow(
              dto.viceLeaderUserId,
              existing.churchId,
            );

    if (
      leaderMemberId &&
      viceLeaderMemberId &&
      leaderMemberId === viceLeaderMemberId
    ) {
      throw new BadRequestException(
        "Líder e Vice-líder não podem ser a mesma pessoa.",
      );
    }

    await this.assertAdultLeaders([leaderMemberId, viceLeaderMemberId]);

    const photoUrl =
      dto.photoUrl === undefined
        ? undefined
        : dto.photoUrl === null
          ? null
          : String(dto.photoUrl);
    const templateColor =
      dto.templateColor === undefined ? undefined : dto.templateColor;
    const galleryUrls =
      dto.galleryUrls === undefined
        ? undefined
        : dto.galleryUrls === null
          ? []
          : dto.galleryUrls;

    const updated = await this.prisma.cell.update({
      where: { id: cellId },
      data: {
        name: dto.name ?? undefined,
        description: dto.description ?? undefined,
        meetingDay: dto.meetingDay ?? undefined,
        meetingTime: dto.meetingTime ?? undefined,

        type: dto.type === undefined ? undefined : dto.type,
        city: dto.city === undefined ? undefined : dto.city,
        neighborhood:
          dto.neighborhood === undefined ? undefined : dto.neighborhood,
        street: dto.street === undefined ? undefined : dto.street,
        number: dto.number === undefined ? undefined : dto.number,
        complement: dto.complement === undefined ? undefined : dto.complement,
        reference: dto.reference === undefined ? undefined : dto.reference,

        leaderId: leaderMemberId,
        viceLeaderId: viceLeaderMemberId,

        photoUrl,
        templateColor,
        galleryUrls,
      },
      select: this.cellSelectList(),
    });

    if (typeof leaderMemberId === "string")
      await this.ensureMemberInCell(updated.id, leaderMemberId);
    if (typeof viceLeaderMemberId === "string")
      await this.ensureMemberInCell(updated.id, viceLeaderMemberId);

    return this.normalizeCellForClient(updated);
  }

  // ===========================================================================
  // DELETE /cells/:id
  // ===========================================================================
  async deleteCell(userId: string, cellId: string) {
    const existing = await this.prisma.cell.findUnique({
      where: { id: cellId },
      select: { id: true, churchId: true },
    });
    if (!existing) throw new NotFoundException("Célula não encontrada.");

    const membership = await this.requireMembership(userId, existing.churchId);
    this.requireManageRole(membership.role as Role);

    await this.prisma.cell.delete({ where: { id: cellId } });
    return { ok: true };
  }

  // ===========================================================================
  // membros da célula
  // ===========================================================================
  async listCellMembers(userId: string, cellId: string) {
    const cell = await this.prisma.cell.findUnique({
      where: { id: cellId },
      select: { id: true, churchId: true, leaderId: true, viceLeaderId: true },
    });
    if (!cell) throw new NotFoundException("Célula não encontrada.");

    const canManage = await this.canManageCell(userId, cell);

    const links = await this.prisma.cellMember.findMany({
      where: { cellId },
      orderBy: { createdAt: "asc" },
      select: {
        createdAt: true,
        member: {
          select: {
            id: true,
            userId: true,
            fullName: true,
            phone: true,
            birthday: true,
            photoUrl: true,
            status: true,
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                photoUrl: true,
              },
            },
          },
        },
      },
    });

    return this.protectMembers(
      links.map((x) => this.normalizeMemberForClient(x.member)),
      canManage,
    );
  }

  async addMember(userId: string, cellId: string, memberId: string) {
    const cell = await this.prisma.cell.findUnique({
      where: { id: cellId },
      select: { id: true, churchId: true },
    });
    if (!cell) throw new NotFoundException("Célula não encontrada.");

    const membership = await this.requireMembership(userId, cell.churchId);
    this.requireManageRole(membership.role as Role);

    const resolvedMemberId = await this.resolveMemberIdFromUserIdOrThrow(
      memberId,
      cell.churchId,
    );

    try {
      await this.prisma.cellMember.create({
        data: { cellId, memberId: resolvedMemberId },
        select: { id: true },
      });
    } catch {
      throw new ConflictException("Este membro já está na célula.");
    }

    return { ok: true };
  }

  async removeMember(userId: string, cellId: string, memberId: string) {
    const cell = await this.prisma.cell.findUnique({
      where: { id: cellId },
      select: { id: true, churchId: true, leaderId: true, viceLeaderId: true },
    });
    if (!cell) throw new NotFoundException("Célula não encontrada.");

    const membership = await this.requireMembership(userId, cell.churchId);
    this.requireManageRole(membership.role as Role);

    if (cell.leaderId === memberId || cell.viceLeaderId === memberId) {
      throw new BadRequestException(
        "Remova o líder/vice da liderança antes de remover da célula.",
      );
    }

    await this.prisma.cellMember.delete({
      where: { cellId_memberId: { cellId, memberId } },
    });

    return { ok: true };
  }

  // ===========================================================================
  // Helpers (Meeting)
  // ===========================================================================
  private toDateLabel(d: Date) {
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }

  private async canManageCell(
    userId: string,
    cell: {
      churchId: string;
      leaderId: string | null;
      viceLeaderId: string | null;
    },
  ) {
    const membership = await this.requireMembership(userId, cell.churchId);
    const role = String(membership.role || "").toUpperCase();

    if (["OWNER", "ADMIN", "LEADER"].includes(role)) return true;

    // permite se o usuário for líder/vice (via Member ligado ao userId)
    const myMember = await this.prisma.member.findFirst({
      where: { churchId: cell.churchId, userId },
      select: { id: true },
    });

    if (!myMember?.id) return false;
    return myMember.id === cell.leaderId || myMember.id === cell.viceLeaderId;
  }

  /**
   * Aceita IDs que podem vir como Member.id OU User.id.
   * Retorna SEMPRE Member.id (apenas os válidos na igreja).
   */
  private async resolveMemberIdsInChurch(churchId: string, ids: string[]) {
    const clean = Array.from(
      new Set((ids || []).map((x) => String(x).trim()).filter(Boolean)),
    );
    if (!clean.length) return [];

    const found = await this.prisma.member.findMany({
      where: {
        churchId,
        OR: [{ id: { in: clean } }, { userId: { in: clean } }],
      },
      select: { id: true, userId: true },
    });

    const byMemberId = new Map(found.map((m) => [m.id, m.id]));
    const byUserId = new Map(
      found.filter((m) => m.userId).map((m) => [m.userId as string, m.id]),
    );

    const out: string[] = [];
    for (const raw of clean) {
      const asMember = byMemberId.get(raw);
      if (asMember) out.push(asMember);
      else {
        const asUser = byUserId.get(raw);
        if (asUser) out.push(asUser);
      }
    }

    return Array.from(new Set(out));
  }

  private async assertMembersBelongToCell(
    cellId: string,
    churchId: string,
    memberIds: string[],
  ) {
    if (!memberIds?.length) return;

    // garante que estão na igreja
    const inChurch = await this.prisma.member.findMany({
      where: { id: { in: memberIds }, churchId },
      select: { id: true },
    });
    const inChurchSet = new Set(inChurch.map((x) => x.id));
    const invalidChurch = memberIds.filter((id) => !inChurchSet.has(id));
    if (invalidChurch.length) {
      throw new BadRequestException(
        `Alguns membros não pertencem a esta igreja: ${invalidChurch.join(", ")}`,
      );
    }

    // garante que são membros da célula
    const links = await this.prisma.cellMember.findMany({
      where: { cellId, memberId: { in: memberIds } },
      select: { memberId: true },
    });
    const inCellSet = new Set(links.map((x) => x.memberId));
    const invalidCell = memberIds.filter((id) => !inCellSet.has(id));
    if (invalidCell.length) {
      throw new BadRequestException(
        `Alguns membros não pertencem a esta célula: ${invalidCell.join(", ")}`,
      );
    }
  }

  // ===========================================================================
  // GET /cells/:id/meetings (LISTA RELATÓRIOS)
  // ===========================================================================
  async listMeetings(userId: string, cellId: string, date?: string) {
    const cell = await this.prisma.cell.findUnique({
      where: { id: cellId },
      select: { id: true, churchId: true },
    });
    if (!cell) throw new NotFoundException("Célula não encontrada.");
    await this.requireMembership(userId, cell.churchId);

    let meetingDateLabel: string | undefined = undefined;
    if (date != null && String(date).trim() !== "") {
      const s = String(date).trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
        throw new BadRequestException(
          "date inválido. Use YYYY-MM-DD (ex: 2026-02-06).",
        );
      }
      meetingDateLabel = s;
    }

    const where: any = { cellId };
    if (meetingDateLabel) where.meetingDateLabel = meetingDateLabel;

    const meetings = await this.prisma.cellMeeting.findMany({
      where,
      orderBy: { meetingDate: "desc" },
      select: {
        id: true,
        cellId: true,
        churchId: true,
        meetingDate: true,
        meetingDateLabel: true,
        meetingTime: true,
        notes: true,
        createdAt: true,
        updatedAt: true,

        // ✅ só o que precisamos pra contar
        presences: { select: { present: true } },
        visitors: { select: { present: true } },

        createdBy: {
          select: { id: true, name: true, email: true, photoUrl: true },
        },
      },
    });

    return meetings.map((m) => {
      const membrosPresentes = (m.presences || []).reduce(
        (acc, p) => acc + (p.present ? 1 : 0),
        0,
      );
      const visitantesPresentes = (m.visitors || []).reduce(
        (acc, v) => acc + (v.present ? 1 : 0),
        0,
      );

      return {
        ...m,
        // opcional: se você não quer devolver arrays, remova esses 2 campos:
        presences: undefined,
        visitors: undefined,

        summary: {
          total: membrosPresentes + visitantesPresentes,
          visitantes: visitantesPresentes,
        },
      };
    });
  }

  // ===========================================================================
  // GET /cells/:id/meetings/:meetingId (DETALHE)
  // ===========================================================================
  async getMeeting(userId: string, cellId: string, meetingId: string) {
    const cell = await this.prisma.cell.findUnique({
      where: { id: cellId },
      select: { id: true, churchId: true, leaderId: true, viceLeaderId: true },
    });
    if (!cell) throw new NotFoundException("Célula não encontrada.");
    const canManage = await this.canManageCell(userId, cell);

    const meeting = await this.prisma.cellMeeting.findFirst({
      where: { id: meetingId, cellId },
      include: {
        createdBy: {
          select: { id: true, name: true, email: true, photoUrl: true },
        },
        presences: {
          orderBy: { createdAt: "asc" },
          select: {
            memberId: true,
            present: true,
            member: {
              select: {
                id: true,
                userId: true,
                birthday: true,
                fullName: true,
                phone: true,
                photoUrl: true,
                status: true,
              },
            },
          },
        },
        visitors: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            name: true,
            phone: true,
            present: true,
            createdAt: true,
          },
        },
      },
    });

    if (!meeting) throw new NotFoundException("Relatório não encontrado.");

    return {
      ...meeting,
      presences: meeting.presences.flatMap((p) => {
        const [member] = this.protectMembers([p.member], canManage);
        return member ? [{ ...p, member }] : [];
      }),
    };
  }

  // ===========================================================================
  // POST /cells/:id/meetings
  // ===========================================================================
  async saveMeeting(userId: string, cellId: string, dto: CreateCellMeetingDto) {
    if (!cellId) throw new BadRequestException("cellId é obrigatório.");

    const cell = await this.prisma.cell.findUnique({
      where: { id: cellId },
      select: { id: true, churchId: true, leaderId: true, viceLeaderId: true },
    });
    if (!cell) throw new NotFoundException("Célula não encontrada.");

    const canManage = await this.canManageCell(userId, {
      churchId: cell.churchId,
      leaderId: cell.leaderId,
      viceLeaderId: cell.viceLeaderId,
    });
    if (!canManage) throw new ForbiddenException("Permissão insuficiente.");

    const meetingDate = new Date(dto.meetingDate);
    if (Number.isNaN(meetingDate.getTime())) {
      throw new BadRequestException(
        "meetingDate inválido (esperado ISO string).",
      );
    }
    const meetingDateLabel = this.toDateLabel(meetingDate);

    const meetingTime =
      dto.meetingTime == null ? null : String(dto.meetingTime).trim() || null;
    if (meetingTime && !/^\d{2}:\d{2}$/.test(meetingTime)) {
      throw new BadRequestException(
        "meetingTime inválido. Use HH:MM (ex: 20:00).",
      );
    }

    const notes = dto.notes == null ? null : String(dto.notes).trim() || null;

    const presentRaw = Array.isArray(dto.presentMemberIds)
      ? dto.presentMemberIds
      : [];
    const presentMemberIds = await this.resolveMemberIdsInChurch(
      cell.churchId,
      presentRaw,
    );

    // exige que o "presente" esteja na célula
    await this.assertMembersBelongToCell(
      cellId,
      cell.churchId,
      presentMemberIds,
    );

    const visitorsRaw = Array.isArray(dto.visitors) ? dto.visitors : [];
    const visitors = visitorsRaw
      .map((v) => ({
        name: String(v?.name || "").trim(),
        phone: v?.phone == null ? null : String(v.phone).trim() || null,
        present: v?.present === false ? false : true,
      }))
      .filter((v) => !!v.name);

    const result = await this.prisma.$transaction(async (tx) => {
      const meeting = await tx.cellMeeting.upsert({
        where: { cellId_meetingDateLabel: { cellId, meetingDateLabel } },
        create: {
          cellId,
          churchId: cell.churchId,
          meetingDate,
          meetingDateLabel,
          meetingTime,
          notes,
          createdById: userId,
        },
        update: {
          meetingDate,
          meetingTime,
          notes,
          createdById: userId, // ✅ mantém autor do último salvamento
        },
        select: {
          id: true,
          cellId: true,
          churchId: true,
          meetingDate: true,
          meetingDateLabel: true,
          meetingTime: true,
          notes: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      // presença (substitui tudo do dia)
      await tx.cellMeetingPresence.deleteMany({
        where: { meetingId: meeting.id },
      });
      if (presentMemberIds.length) {
        await tx.cellMeetingPresence.createMany({
          data: presentMemberIds.map((memberId) => ({
            meetingId: meeting.id,
            memberId,
            present: true,
          })),
        });
      }

      // visitantes (substitui tudo do dia)
      await tx.cellMeetingVisitor.deleteMany({
        where: { meetingId: meeting.id },
      });
      if (visitors.length) {
        await tx.cellMeetingVisitor.createMany({
          data: visitors.map((v) => ({
            meetingId: meeting.id,
            name: v.name.slice(0, 120),
            phone: v.phone ? v.phone.slice(0, 40) : null,
            present: v.present,
          })),
        });
      }

      // retorna completo
      const full = await tx.cellMeeting.findUnique({
        where: { id: meeting.id },
        select: {
          id: true,
          cellId: true,
          churchId: true,
          meetingDate: true,
          meetingDateLabel: true,
          meetingTime: true,
          notes: true,
          createdAt: true,
          updatedAt: true,

          createdBy: {
            select: { id: true, name: true, email: true, photoUrl: true },
          },

          presences: {
            orderBy: { createdAt: "asc" },
            select: {
              memberId: true,
              present: true,
              member: {
                select: {
                  id: true,
                  userId: true,
                  fullName: true,
                  phone: true,
                  photoUrl: true,
                  status: true,
                  user: {
                    select: {
                      id: true,
                      name: true,
                      email: true,
                      photoUrl: true,
                    },
                  },
                },
              },
            },
          },
          visitors: {
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              name: true,
              phone: true,
              present: true,
              createdAt: true,
            },
          },
        },
      });

      return full;
    });

    const presentCount =
      result?.presences?.filter((p) => p.present).length ?? 0;
    const visitorsPresent =
      result?.visitors?.filter((v) => v.present).length ?? 0;

    return {
      ...result,
      presentCount: presentCount + visitorsPresent,
      membersPresent: presentCount,
      visitorsPresent,
      visitorsCount: result?.visitors?.length ?? 0,
    };
  }
}
