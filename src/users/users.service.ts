// src/users/users.service.ts
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) { }

  private log(message: string, data?: any) {
    if (data !== undefined) {
      console.log(`🟦 [UsersService] ${message}`, data);
      return;
    }

    console.log(`🟦 [UsersService] ${message}`);
  }

  async requireActiveChurch(userId: string): Promise<string> {
    this.log("requireActiveChurch: input userId", userId);

    const user = await (this.prisma as any).user.findUnique({
      where: {
        id: userId,
      },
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
      },
    });

    this.log("requireActiveChurch: user fetched", user);

    if (!user) {
      throw new NotFoundException("Usuário não encontrado.");
    }

    if (!user.activeChurchId) {
      throw new BadRequestException("Usuário não possui igreja ativa.");
    }

    const membership = await (this.prisma as any).member.findFirst({
      where: {
        churchId: user.activeChurchId,
        userId: user.id,
      },
      select: {
        id: true,
        churchId: true,
        userId: true,
        fullName: true,
      },
    });

    this.log("requireActiveChurch: membership in activeChurch", membership);

    if (!membership) {
      throw new BadRequestException(
        "Usuário não possui vínculo com a igreja ativa.",
      );
    }

    return user.activeChurchId;
  }

  async resolveMemberIdInActiveChurch(
    userId: string,
    churchId: string,
  ): Promise<string | null> {
    this.log("resolveMemberIdInActiveChurch: input", {
      userId,
      churchId,
    });

    const user = await (this.prisma as any).user.findUnique({
      where: {
        id: userId,
      },
      select: {
        id: true,
        firebaseUid: true,
      },
    });

    const memberByUserId = await (this.prisma as any).member.findFirst({
      where: {
        churchId,
        userId,
      },
      select: {
        id: true,
        userId: true,
        fullName: true,
      },
    });

    if (memberByUserId?.id) {
      this.log("resolveMemberIdInActiveChurch: found by userId", memberByUserId);
      return memberByUserId.id;
    }

    if (user?.firebaseUid) {
      const memberByFirebaseUid = await (this.prisma as any).member.findFirst({
        where: {
          churchId,
          userId: user.firebaseUid,
        },
        select: {
          id: true,
          userId: true,
          fullName: true,
        },
      });

      if (memberByFirebaseUid?.id) {
        this.log(
          "resolveMemberIdInActiveChurch: found by firebaseUid",
          memberByFirebaseUid,
        );
        return memberByFirebaseUid.id;
      }
    }

    this.log("resolveMemberIdInActiveChurch: not found", {
      userId,
      firebaseUid: user?.firebaseUid,
      churchId,
    });

    return null;
  }

  async getMe(userId: string) {
    this.log("getMe: start userId", userId);

    const user = await (this.prisma as any).user.findUnique({
      where: {
        id: userId,
      },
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
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user) {
      throw new NotFoundException("Usuário não encontrado.");
    }

    this.log("getMe: result", user);

    return user;
  }

  async updateMe(userId: string, data: any) {
    this.log("updateMe: start", {
      userId,
      data,
    });

    const payload: any = {};

    if (data?.name !== undefined) payload.name = data.name;
    if (data?.phone !== undefined) payload.phone = data.phone;
    if (data?.photoUrl !== undefined) payload.photoUrl = data.photoUrl;
    if (data?.city !== undefined) payload.city = data.city;
    if (data?.neighborhood !== undefined) payload.neighborhood = data.neighborhood;
    if (data?.street !== undefined) payload.street = data.street;
    if (data?.number !== undefined) payload.number = data.number;

    if (data?.birthday !== undefined) {
      payload.birthday = data.birthday ? new Date(data.birthday) : null;
    }

    if (data?.birthDate !== undefined) {
      payload.birthday = data.birthDate ? new Date(data.birthDate) : null;
    }

    if (Object.keys(payload).length === 0) {
      return this.getMe(userId);
    }

    const updated = await (this.prisma as any).user.update({
      where: {
        id: userId,
      },
      data: payload,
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
        createdAt: true,
        updatedAt: true,
      },
    });

    this.log("updateMe: updated", updated);

    return updated;
  }

  async getChurchMembers(userId: string) {
    this.log("getChurchMembers: start userId", userId);

    const churchId = await this.requireActiveChurch(userId);

    this.log("getChurchMembers: active churchId", churchId);

    const members = await (this.prisma as any).member.findMany({
      where: {
        churchId,
      },
      select: {
        id: true,
        churchId: true,
        userId: true,
        fullName: true,
        phone: true,
        photoUrl: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            photoUrl: true,
            birthday: true,
          },
        },
      },
      orderBy: {
        fullName: "asc",
      },
    });

    this.log(
      "getChurchMembers: members raw",
      members.map((member: any) => ({
        id: member.id,
        churchId: member.churchId,
        userId: member.userId,
        fullName: member.fullName,
        phone: member.phone,
        photoUrl: member.photoUrl,
        user: member.user
          ? {
            id: member.user.id,
            name: member.user.name,
            email: member.user.email,
            phone: member.user.phone,
            photoUrl: member.user.photoUrl,
            birthday: member.user.birthday,
          }
          : null,
      })),
    );

    const result = members.map((member: any) => {
      const birthday = member.user?.birthday ?? null;

      return {
        id: member.id,
        churchId: member.churchId,
        userId: member.userId,

        name: member.user?.name || member.fullName || "Membro sem nome",
        fullName: member.user?.name || member.fullName || "Membro sem nome",

        email: member.user?.email || null,
        phone: member.user?.phone || member.phone || null,
        photoUrl: member.user?.photoUrl || member.photoUrl || null,

        birthday,
        birthDate: birthday,

        // O model Member não tem role/status.
        // Mantemos padrão para não quebrar o front.
        role: "MEMBER",
        status: "ACTIVE",
      };
    });

    this.log(
      "getChurchMembers: result with birthday",
      result.map((member: any) => ({
        id: member.id,
        userId: member.userId,
        name: member.name,
        birthday: member.birthday,
        birthDate: member.birthDate,
        photoUrl: member.photoUrl,
      })),
    );

    return result;
  }

  async getMyMinistries(userId: string) {
    const churchId = await this.requireActiveChurch(userId);

    this.log("getMyMinistries: using churchId", churchId);

    const allLinksCount = await (this.prisma as any).ministryMember.count({
      where: {
        churchId,
      },
    });

    this.log("getMyMinistries: links count by church", allLinksCount);

    const me = await (this.prisma as any).user.findUnique({
      where: {
        id: userId,
      },
      select: {
        id: true,
        firebaseUid: true,
      },
    });

    const firebaseLinksCount = me?.firebaseUid
      ? await (this.prisma as any).ministryMember.count({
        where: {
          userId: me.firebaseUid,
        },
      })
      : 0;

    this.log("getMyMinistries: links count by firebaseUid if mismatch", {
      firebaseUid: me?.firebaseUid,
      firebaseLinksCount,
    });

    const links = await (this.prisma as any).ministryMember.findMany({
      where: {
        churchId,
        OR: [
          {
            userId,
          },
          ...(me?.firebaseUid
            ? [
              {
                userId: me.firebaseUid,
              },
            ]
            : []),
        ],
      },
      include: {
        ministry: true,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    this.log("getMyMinistries: links fetched filtered", links);

    const mapped = links.map((x: any) => ({
      id: x.ministry?.id || x.ministryId,
      ministryId: x.ministry?.id || x.ministryId,
      name: x.ministry?.name || x.ministryName || "Ministério",
      description: x.ministry?.description || null,
      role: x.role || "MEMBER",
      status: x.status || "ACTIVE",
      linkId: x.id,
    }));

    this.log("getMyMinistries: mapped", mapped);

    return mapped;
  }

  async getMyLeaderCells(userId: string) {
    const churchId = await this.requireActiveChurch(userId);

    const myMemberId = await this.resolveMemberIdInActiveChurch(userId, churchId);

    this.log("getMyLeaderCells: myMemberId", myMemberId);

    if (!myMemberId) {
      return {
        leaderCells: [],
        viceLeaderCells: [],
      };
    }

    const [leaderCells, viceLeaderCells] = await Promise.all([
      (this.prisma as any).cell.findMany({
        where: {
          churchId,
          leaderId: myMemberId,
        },
        include: {
          leader: true,
          viceLeader: true,
        },
        orderBy: {
          name: "asc",
        },
      }),

      (this.prisma as any).cell.findMany({
        where: {
          churchId,
          viceLeaderId: myMemberId,
        },
        include: {
          leader: true,
          viceLeader: true,
        },
        orderBy: {
          name: "asc",
        },
      }),
    ]);

    this.log("getMyLeaderCells: leaderCells raw", leaderCells);
    this.log("getMyLeaderCells: viceLeaderCells raw", viceLeaderCells);

    const norm = (cell: any) => ({
      id: cell.id,
      name: cell.name,
      description: cell.description || null,
      address: cell.address || null,
      meetingDay: cell.meetingDay || null,
      meetingTime: cell.meetingTime || null,
      status: cell.status || "ACTIVE",
      leaderId: cell.leaderId || null,
      leaderName: cell.leader?.fullName || cell.leader?.name || null,
      viceLeaderId: cell.viceLeaderId || null,
      viceLeaderName: cell.viceLeader?.fullName || cell.viceLeader?.name || null,
    });

    return {
      leaderCells: leaderCells.map(norm),
      viceLeaderCells: viceLeaderCells.map(norm),
    };
  }

  async getMyDashboard(userId: string) {
    this.log("getMyDashboard: start userId", userId);

    const churchId = await this.requireActiveChurch(userId);

    this.log("getMyDashboard: active churchId", churchId);

    const myMember = await (this.prisma as any).member.findFirst({
      where: {
        churchId,
        userId,
      },
      select: {
        id: true,
        churchId: true,
        userId: true,
        fullName: true,
        phone: true,
        photoUrl: true,
      },
    });

    this.log("getMyDashboard: myMember", myMember);

    let myCell: any = null;

    if (myMember?.id) {
      const link = await (this.prisma as any).cellMember.findFirst({
        where: {
          memberId: myMember.id,
        },
        include: {
          cell: true,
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
      member: myMember,
      cell: myCell,
      ministries,
      leaderCells: leaderInfo.leaderCells,
      viceLeaderCells: leaderInfo.viceLeaderCells,
    };

    this.log("getMyDashboard: result", result);

    return result;
  }

  async getMemberFull(requesterId: string, targetUserId: string) {
    const requester = await (this.prisma as any).user.findUnique({
      where: { id: requesterId },
      select: { activeChurchId: true },
    });

    const activeChurchId = requester?.activeChurchId as string | null;
    if (!activeChurchId) {
      throw new ForbiddenException("Sem igreja ativa.");
    }

    const membership = await (this.prisma as any).churchMember.findFirst({
      where: {
        userId: requesterId,
        churchId: activeChurchId,
        status: "ACTIVE",
      },
      select: { role: true },
    });

    const allowedRoles: string[] = ["OWNER", "ADMIN", "LEADER"];
    if (!membership || !allowedRoles.includes(membership.role as string)) {
      throw new ForbiddenException("Sem permissão.");
    }

    const targetMembership = await (this.prisma as any).churchMember.findFirst({
      where: {
        userId: targetUserId,
        churchId: activeChurchId,
        status: "ACTIVE",
      },
      select: { role: true, status: true },
    });

    if (!targetMembership) {
      throw new NotFoundException("Membro não encontrado nesta igreja.");
    }

    const user = await (this.prisma as any).user.findUnique({
      where: { id: targetUserId },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        photoUrl: true,
        birthday: true,
        city: true,
        neighborhood: true,
        street: true,
        number: true,
      },
    });

    if (!user) throw new NotFoundException("Usuário não encontrado.");

    return {
      ...user,
      role: targetMembership.role as string,
      status: targetMembership.status as string,
    };
  }


}