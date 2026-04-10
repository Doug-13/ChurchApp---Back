// src/users/users.service.ts
import { BadRequestException, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

type UpdateMeDto = {
  name?: string;
  phone?: string;
  photoUrl?: string;
  birthday?: string; // ISO
  city?: string;
  neighborhood?: string;
  street?: string;
  number?: string;
};

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  // ✅ log helper
  private log(label: string, data?: any) {
    try {
      console.log(`🟦 [UsersService] ${label}`, data ?? "");
    } catch {
      console.log(`🟦 [UsersService] ${label}`);
    }
  }

  private async requireActiveChurch(userId: string) {
    this.log("requireActiveChurch: input userId", userId);

    const me = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        firebaseUid: true,
        email: true,
        name: true,
        photoUrl: true,

        // ✅ perfil novo
        phone: true,
        birthday: true,
        city: true,
        neighborhood: true,
        street: true,
        number: true,

        activeChurchId: true,
      },
    });

    this.log("requireActiveChurch: user fetched", me);

    if (!me) throw new BadRequestException("Usuário não encontrado.");
    if (!me.activeChurchId) {
      this.log("requireActiveChurch: NO activeChurchId => dashboard will be empty");
      throw new BadRequestException("Nenhuma igreja ativa definida (activeChurchId).");
    }

    // log extra: ver se membership existe nessa activeChurch
    const membership = await this.prisma.churchMember.findUnique({
      where: { churchId_userId: { churchId: me.activeChurchId, userId } },
      select: { id: true, role: true, status: true },
    });
    this.log("requireActiveChurch: membership in activeChurch", membership);

    return me.activeChurchId;
  }

  private async resolveMemberIdInActiveChurch(userId: string, churchId: string) {
    this.log("resolveMemberIdInActiveChurch: input", { userId, churchId });

    const member = await this.prisma.member.findFirst({
      where: { churchId, userId },
      select: { id: true, churchId: true, userId: true, fullName: true },
    });

    this.log("resolveMemberIdInActiveChurch: member found", member);
    return member?.id || null;
  }

  // ==========================
  // PATCH /users/me
  // ==========================
  async updateMe(userId: string, dto: UpdateMeDto) {
    this.log("updateMe: input", { userId, dto });

    if (!userId) throw new BadRequestException("Usuário não autenticado.");

    // só para log (antes/depois)
    const before = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        firebaseUid: true,
        email: true,
        name: true,
        photoUrl: true,
        phone: true,
        birthday: true,
        city: true,
        neighborhood: true,
        street: true,
        number: true,
        activeChurchId: true,
        updatedAt: true,
      },
    });

    this.log("updateMe: before", before);

    if (!before) throw new BadRequestException("Usuário não encontrado.");

    const data: any = {
      name: dto?.name !== undefined ? String(dto.name).trim() : undefined,
      phone: dto?.phone !== undefined ? String(dto.phone).trim() : undefined,
      photoUrl: dto?.photoUrl !== undefined ? (String(dto.photoUrl).trim() || null) : undefined,

      // ISO do app -> Date
      birthday: dto?.birthday !== undefined ? (dto.birthday ? new Date(dto.birthday) : null) : undefined,

      city: dto?.city !== undefined ? String(dto.city).trim() : undefined,
      neighborhood: dto?.neighborhood !== undefined ? String(dto.neighborhood).trim() : undefined,
      street: dto?.street !== undefined ? String(dto.street).trim() : undefined,
      number: dto?.number !== undefined ? String(dto.number).trim() : undefined,
    };

    // remove undefined (não altera o campo)
    Object.keys(data).forEach((k) => data[k] === undefined && delete data[k]);

    this.log("updateMe: prisma data (after cleanup)", data);

    try {
      const updated = await this.prisma.user.update({
        where: { id: userId },
        data,
      });

      this.log("updateMe: updated", {
        id: updated.id,
        name: updated.name,
        phone: (updated as any).phone,
        photoUrl: updated.photoUrl,
        birthday: (updated as any).birthday,
        city: (updated as any).city,
        neighborhood: (updated as any).neighborhood,
        street: (updated as any).street,
        number: (updated as any).number,
        updatedAt: updated.updatedAt,
      });

      return updated;
    } catch (e: any) {
      this.log("updateMe: prisma error", {
        message: e?.message,
        code: e?.code,
        meta: e?.meta,
      });
      throw new BadRequestException(e?.message || "Não foi possível atualizar o usuário.");
    }
  }

  // ==========================
  // GET /users/me/ministries
  // ==========================
  async getMyMinistries(userId: string) {
    const churchId = await this.requireActiveChurch(userId);

    this.log("getMyMinistries: using churchId", churchId);

    // DEBUG: quantos links existem pro userId (sem filtro church)
    const allLinksCount = await this.prisma.ministryMember.count({
      where: { userId },
    });
    this.log("getMyMinistries: links count (no church filter)", allLinksCount);

    // DEBUG: tenta achar por firebaseUid também (caso tenha gravado errado)
    const me = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { firebaseUid: true },
    });

    const firebaseLinksCount = me?.firebaseUid
      ? await this.prisma.ministryMember.count({
          where: { userId: me.firebaseUid as any },
        })
      : 0;

    this.log("getMyMinistries: links count by firebaseUid (if mismatch)", {
      firebaseUid: me?.firebaseUid,
      firebaseLinksCount,
    });

    const links = await this.prisma.ministryMember.findMany({
      where: {
        userId, // ✅ aqui tem que ser User.id
        ministry: { churchId }, // ✅ filtra pela active church
      },
      orderBy: [{ createdAt: "desc" }],
      select: {
        id: true,
        userId: true,
        roleName: true,
        createdAt: true,
        ministry: {
          select: { id: true, name: true, color: true, icon: true, churchId: true },
        },
      },
    });

    this.log("getMyMinistries: links fetched (filtered)", links);

    const mapped = links.map((x) => ({
      id: x.ministry.id,
      name: x.ministry.name,
      color: x.ministry.color,
      icon: x.ministry.icon,
      roleName: x.roleName,
      churchId: x.ministry.churchId,
    }));

    this.log("getMyMinistries: mapped", mapped);

    return mapped;
  }

  // ==========================
  // GET /users/me/leader-cells
  // ==========================
  async getMyLeaderCells(userId: string) {
    const churchId = await this.requireActiveChurch(userId);

    const myMemberId = await this.resolveMemberIdInActiveChurch(userId, churchId);

    this.log("getMyLeaderCells: myMemberId", myMemberId);

    if (!myMemberId) {
      this.log("getMyLeaderCells: NO member found for (churchId,userId) => returning empty");
      return {
        churchId,
        leaderCells: [],
        viceLeaderCells: [],
      };
    }

    const [leaderCells, viceLeaderCells] = await Promise.all([
      this.prisma.cell.findMany({
        where: { churchId, leaderId: myMemberId },
        orderBy: [{ name: "asc" }],
        select: {
          id: true,
          name: true,
          meetingDay: true,
          meetingTime: true,
          templateColor: true,
          photoUrl: true,
          city: true,
          neighborhood: true,
          street: true,
          number: true,
          _count: { select: { members: true } },
        },
      }),

      this.prisma.cell.findMany({
        where: { churchId, viceLeaderId: myMemberId },
        orderBy: [{ name: "asc" }],
        select: {
          id: true,
          name: true,
          meetingDay: true,
          meetingTime: true,
          templateColor: true,
          photoUrl: true,
          city: true,
          neighborhood: true,
          street: true,
          number: true,
          _count: { select: { members: true } },
        },
      }),
    ]);

    this.log("getMyLeaderCells: leaderCells raw", leaderCells);
    this.log("getMyLeaderCells: viceLeaderCells raw", viceLeaderCells);

    const norm = (c: any) => ({
      ...c,
      membersCount: c?._count?.members ?? 0,
    });

    return {
      churchId,
      leaderCells: leaderCells.map(norm),
      viceLeaderCells: viceLeaderCells.map(norm),
    };
  }

  // ==========================
  // GET /users/me/dashboard
  // ==========================
  async getMyDashboard(userId: string) {
    this.log("getMyDashboard: start userId", userId);

    const churchId = await this.requireActiveChurch(userId);
    this.log("getMyDashboard: active churchId", churchId);

    // ✅ Tenta buscar a "célula que o usuário corresponde"
    const myMember = await this.prisma.member.findFirst({
      where: { churchId, userId },
      select: { id: true, fullName: true },
    });
    this.log("getMyDashboard: myMember", myMember);

    let myCell: any = null;
    if (myMember?.id) {
      const link = await this.prisma.cellMember.findFirst({
        where: { memberId: myMember.id },
        orderBy: { createdAt: "asc" },
        select: {
          cell: {
            select: {
              id: true,
              name: true,
              meetingDay: true,
              meetingTime: true,
              templateColor: true,
              photoUrl: true,
            },
          },
        },
      });
      myCell = link?.cell ?? null;
    }
    this.log("getMyDashboard: myCell resolved", myCell);

    const [ministries, leaderInfo] = await Promise.all([
      this.getMyMinistries(userId),
      this.getMyLeaderCells(userId),
    ]);

    const result = {
      churchId,
      cell: myCell,
      ministries,
      leaderCells: leaderInfo.leaderCells,
      viceLeaderCells: leaderInfo.viceLeaderCells,
    };

    this.log("getMyDashboard: result", result);
    return result;
  }
}
