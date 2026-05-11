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
  constructor(private readonly prisma: PrismaService) {}

  private log(message: string, data?: any) {
    if (data !== undefined) {
      console.log(`🟦 [UsersService] ${message}`, data);
      return;
    }
    console.log(`🟦 [UsersService] ${message}`);
  }

  // ✅ Resolve churchId ativo — tenta activeChurchId, depois ChurchMember ativo
  async requireActiveChurch(userId: string): Promise<string> {
    this.log("requireActiveChurch: input userId", userId);

    const user = await (this.prisma as any).user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        firebaseUid: true,
        email: true,
        name: true,
        activeChurchId: true,
      },
    });

    this.log("requireActiveChurch: user fetched", user);

    if (!user) {
      throw new NotFoundException("Usuário não encontrado.");
    }

    // ✅ Tenta activeChurchId primeiro
    let churchId = user.activeChurchId as string | null;

    // ✅ Fallback: busca pelo ChurchMember ativo (tabela correta do schema)
    if (!churchId) {
      const activeMembership = await (this.prisma as any).churchMember.findFirst({
        where: {
          userId,
          status: "ACTIVE",
        },
        select: { churchId: true },
        orderBy: { createdAt: "desc" },
      });

      // ✅ Fallback 2: tenta pelo firebaseUid caso o userId salvo seja diferente
      if (!activeMembership && user.firebaseUid) {
        const membershipByFirebase = await (this.prisma as any).churchMember.findFirst({
          where: {
            userId: user.firebaseUid,
            status: "ACTIVE",
          },
          select: { churchId: true },
          orderBy: { createdAt: "desc" },
        });

        if (membershipByFirebase?.churchId) {
          churchId = membershipByFirebase.churchId;
          // ✅ Persiste o activeChurchId para as próximas chamadas
          await (this.prisma as any).user.update({
            where: { id: userId },
            data: { activeChurchId: churchId },
          });
        }
      } else if (activeMembership?.churchId) {
        churchId = activeMembership.churchId;
        // ✅ Persiste o activeChurchId para as próximas chamadas
        await (this.prisma as any).user.update({
          where: { id: userId },
          data: { activeChurchId: churchId },
        });
      }
    }

    this.log("requireActiveChurch: resolved churchId", churchId);

    if (!churchId) {
      throw new BadRequestException(
        "Usuário não possui vínculo com nenhuma igreja ativa.",
      );
    }

    // ✅ Verifica vínculo no ChurchMember (tabela correta)
    const membership = await (this.prisma as any).churchMember.findFirst({
      where: {
        churchId,
        userId,
        status: "ACTIVE",
      },
      select: { id: true, churchId: true, userId: true },
    });

    // ✅ Fallback: verifica pelo firebaseUid
    const membershipFinal =
      membership ??
      (user.firebaseUid
        ? await (this.prisma as any).churchMember.findFirst({
            where: {
              churchId,
              userId: user.firebaseUid,
              status: "ACTIVE",
            },
            select: { id: true, churchId: true, userId: true },
          })
        : null);

    this.log("requireActiveChurch: membership in activeChurch", membershipFinal);

    if (!membershipFinal) {
      throw new BadRequestException(
        "Usuário não possui vínculo com a igreja ativa.",
      );
    }

    return churchId;
  }

  async resolveMemberIdInActiveChurch(
    userId: string,
    churchId: string,
  ): Promise<string | null> {
    this.log("resolveMemberIdInActiveChurch: input", { userId, churchId });

    const user = await (this.prisma as any).user.findUnique({
      where: { id: userId },
      select: { id: true, firebaseUid: true },
    });

    // Tenta na tabela member (legado)
    const memberByUserId = await (this.prisma as any).member.findFirst({
      where: { churchId, userId },
      select: { id: true, userId: true, fullName: true },
    });

    if (memberByUserId?.id) {
      this.log("resolveMemberIdInActiveChurch: found by userId in member", memberByUserId);
      return memberByUserId.id;
    }

    if (user?.firebaseUid) {
      const memberByFirebaseUid = await (this.prisma as any).member.findFirst({
        where: { churchId, userId: user.firebaseUid },
        select: { id: true, userId: true, fullName: true },
      });

      if (memberByFirebaseUid?.id) {
        this.log("resolveMemberIdInActiveChurch: found by firebaseUid in member", memberByFirebaseUid);
        return memberByFirebaseUid.id;
      }
    }

    // ✅ Fallback: tenta na tabela ChurchMember
    const churchMemberByUserId = await (this.prisma as any).churchMember.findFirst({
      where: { churchId, userId, status: "ACTIVE" },
      select: { id: true, userId: true },
    });

    if (churchMemberByUserId?.id) {
      this.log("resolveMemberIdInActiveChurch: found by userId in ChurchMember", churchMemberByUserId);
      return churchMemberByUserId.id;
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
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user) {
      throw new NotFoundException("Usuário não encontrado.");
    }

    // ✅ Se não tem activeChurchId, tenta resolver pelo ChurchMember
    if (!user.activeChurchId) {
      const membership = await (this.prisma as any).churchMember.findFirst({
        where: { userId, status: "ACTIVE" },
        select: { churchId: true, role: true },
        orderBy: { createdAt: "desc" },
      });

      if (membership?.churchId) {
        await (this.prisma as any).user.update({
          where: { id: userId },
          data: { activeChurchId: membership.churchId },
        });
        (user as any).activeChurchId = membership.churchId;
      }
    }

    // ✅ Retorna o membership/role junto para o AuthContext derivar isAdmin
    const membership = await (this.prisma as any).churchMember.findFirst({
      where: {
        userId,
        churchId: (user as any).activeChurchId,
        status: "ACTIVE",
      },
      select: { role: true, status: true, churchId: true },
    });

    this.log("getMe: result", { ...user, membership });

    return {
      ...user,
      membership: membership ?? null,
    };
  }

  async updateMe(userId: string, data: any) {
    this.log("updateMe: start", { userId, data });

    const payload: any = {};

    if (data?.name        !== undefined) payload.name         = data.name;
    if (data?.phone       !== undefined) payload.phone        = data.phone;
    if (data?.photoUrl    !== undefined) payload.photoUrl     = data.photoUrl;
    if (data?.city        !== undefined) payload.city         = data.city;
    if (data?.neighborhood!== undefined) payload.neighborhood = data.neighborhood;
    if (data?.street      !== undefined) payload.street       = data.street;
    if (data?.number      !== undefined) payload.number       = data.number;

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
      where: { id: userId },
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

    // ✅ Busca na tabela ChurchMember (schema atual) com fallback para member (legado)
    const churchMembers = await (this.prisma as any).churchMember.findMany({
      where: { churchId, status: "ACTIVE" },
      select: {
        id: true,
        churchId: true,
        userId: true,
        role: true,
        status: true,
        createdAt: true,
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
      orderBy: { createdAt: "asc" },
    });

    this.log("getChurchMembers: churchMembers count", churchMembers.length);

    // ✅ Busca também na tabela member (legado) para não perder dados antigos
    const legacyMembers = await (this.prisma as any).member.findMany({
      where: { churchId },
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
      orderBy: { fullName: "asc" },
    });

    this.log("getChurchMembers: legacyMembers count", legacyMembers.length);

    // ✅ Mescla os dois — ChurchMember tem precedência, deduplicado por userId
    const userIdsSeen = new Set<string>();
    const result: any[] = [];

    // Primeiro os ChurchMembers (dados mais recentes e com role/status corretos)
    for (const cm of churchMembers) {
      const uid = cm.userId;
      if (uid) userIdsSeen.add(uid);

      result.push({
        id: cm.id,
        churchId: cm.churchId,
        userId: uid,
        name: cm.user?.name || "Membro sem nome",
        fullName: cm.user?.name || "Membro sem nome",
        email: cm.user?.email || null,
        phone: cm.user?.phone || null,
        photoUrl: cm.user?.photoUrl || null,
        birthday: cm.user?.birthday ?? null,
        birthDate: cm.user?.birthday ?? null,
        role: cm.role || "MEMBER",
        status: cm.status || "ACTIVE",
      });
    }

    // Depois os legados não duplicados
    for (const lm of legacyMembers) {
      const uid = lm.userId;
      if (uid && userIdsSeen.has(uid)) continue; // já foi pelo ChurchMember
      if (uid) userIdsSeen.add(uid);

      result.push({
        id: lm.id,
        churchId: lm.churchId,
        userId: uid,
        name: lm.user?.name || lm.fullName || "Membro sem nome",
        fullName: lm.user?.name || lm.fullName || "Membro sem nome",
        email: lm.user?.email || null,
        phone: lm.user?.phone || lm.phone || null,
        photoUrl: lm.user?.photoUrl || lm.photoUrl || null,
        birthday: lm.user?.birthday ?? null,
        birthDate: lm.user?.birthday ?? null,
        role: "MEMBER",
        status: "ACTIVE",
      });
    }

    // Ordena por nome
    result.sort((a, b) =>
      String(a.name).localeCompare(String(b.name), "pt-BR"),
    );

    this.log("getChurchMembers: final count", result.length);

    return result;
  }

  async getMyMinistries(userId: string) {
    const churchId = await this.requireActiveChurch(userId);

    this.log("getMyMinistries: using churchId", churchId);

    const me = await (this.prisma as any).user.findUnique({
      where: { id: userId },
      select: { id: true, firebaseUid: true },
    });

    const links = await (this.prisma as any).ministryMember.findMany({
      where: {
        churchId,
        OR: [
          { userId },
          ...(me?.firebaseUid ? [{ userId: me.firebaseUid }] : []),
        ],
      },
      include: { ministry: true },
      orderBy: { createdAt: "desc" },
    });

    this.log("getMyMinistries: links fetched", links.length);

    return links.map((x: any) => ({
      id: x.ministry?.id || x.ministryId,
      ministryId: x.ministry?.id || x.ministryId,
      name: x.ministry?.name || x.ministryName || "Ministério",
      description: x.ministry?.description || null,
      role: x.role || "MEMBER",
      status: x.status || "ACTIVE",
      linkId: x.id,
    }));
  }

  async getMyLeaderCells(userId: string) {
    const churchId = await this.requireActiveChurch(userId);
    const myMemberId = await this.resolveMemberIdInActiveChurch(userId, churchId);

    this.log("getMyLeaderCells: myMemberId", myMemberId);

    if (!myMemberId) {
      return { leaderCells: [], viceLeaderCells: [] };
    }

    const [leaderCells, viceLeaderCells] = await Promise.all([
      (this.prisma as any).cell.findMany({
        where: { churchId, leaderId: myMemberId },
        include: { leader: true, viceLeader: true },
        orderBy: { name: "asc" },
      }),
      (this.prisma as any).cell.findMany({
        where: { churchId, viceLeaderId: myMemberId },
        include: { leader: true, viceLeader: true },
        orderBy: { name: "asc" },
      }),
    ]);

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

    // ✅ Busca em ambas as tabelas
    const myMember =
      (await (this.prisma as any).member.findFirst({
        where: { churchId, userId },
        select: {
          id: true, churchId: true, userId: true,
          fullName: true, phone: true, photoUrl: true,
        },
      })) ??
      (await (this.prisma as any).churchMember.findFirst({
        where: { churchId, userId, status: "ACTIVE" },
        select: {
          id: true, churchId: true, userId: true,
          role: true, status: true,
        },
      }));

    this.log("getMyDashboard: myMember", myMember);

    let myCell: any = null;
    if (myMember?.id) {
      const link = await (this.prisma as any).cellMember.findFirst({
        where: { memberId: myMember.id },
        include: { cell: true },
      });
      myCell = link?.cell ?? null;
    }

    this.log("getMyDashboard: myCell", myCell);

    const [ministries, leaderInfo] = await Promise.all([
      this.getMyMinistries(userId),
      this.getMyLeaderCells(userId),
    ]);

    return {
      churchId,
      member: myMember,
      cell: myCell,
      ministries,
      leaderCells: leaderInfo.leaderCells,
      viceLeaderCells: leaderInfo.viceLeaderCells,
    };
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

    // ✅ Verifica permissão no ChurchMember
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

    // ✅ Busca dados do membro alvo no ChurchMember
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
        id: true, name: true, email: true, phone: true,
        photoUrl: true, birthday: true, city: true,
        neighborhood: true, street: true, number: true,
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