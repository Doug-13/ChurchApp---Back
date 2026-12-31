// src/users/users.service.ts
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { FilesService } from "../files/files.service";
import { admin, initFirebaseAdmin } from "../auth/firebase-admin";
import { isAdFreeActive, isPlatformAdmin } from "../billing/ad-free";
import { UpdateMemberDto } from "./dto/update-member.dto";

// ─── Constantes de permissões ─────────────────────────────────────────────────

const MANAGER_ROLES = ["OWNER", "ADMIN"];

const ROLE_WEIGHT: Record<string, number> = {
  MEMBER: 1,
  LEADER: 2,
  ADMIN: 3,
  OWNER: 4,
};

const ALLOWED_PERM_KEYS = new Set([
  "canAccessCells", "canViewCellDetails", "canRegisterMeeting",
  "canManageCells", "canCreateCell", "canDeleteCell",
  "canViewEvents", "canCreateEvent", "canEditEvent",
  "canDeleteEvent", "canManageEventScales",
  "canViewNews", "canPublishNews", "canEditNews", "canDeleteNews",
  "canViewMembers", "canManageMembers", "canEditMemberRole",
  "canDeleteMember", "canApproveMember", "canViewBirthdays",
  "canViewMinistries", "canManageMinistries", "canCreateMinistry", "canDeleteMinistry",
  "canAccessSchedules", "canManageSchedules",
  "canAccessAdmin", "canViewReports", "canManageChurchProfile",
  "canAccessRepertoires", "canManageRepertoires", "canManageSongCatalog",
]);

// ─── Service ──────────────────────────────────────────────────────────────────

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
  ) { }

  private log(message: string, data?: any) {
    // Logs detalhados só fora de produção: eles incluem dados pessoais.
    if (process.env.NODE_ENV === "production") return;
    if (data !== undefined) {
      console.log(`🟦 [UsersService] ${message}`, data);
      return;
    }
    console.log(`🟦 [UsersService] ${message}`);
  }

  // ─── requireActiveChurch ────────────────────────────────────────────────────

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

    if (!user) throw new NotFoundException("Usuário não encontrado.");

    let churchId = user.activeChurchId as string | null;

    if (!churchId) {
      const activeMembership = await (this.prisma as any).churchMember.findFirst({
        where: { userId, status: "ACTIVE" },
        select: { churchId: true },
        orderBy: { createdAt: "desc" },
      });

      if (!activeMembership && user.firebaseUid) {
        const membershipByFirebase = await (this.prisma as any).churchMember.findFirst({
          where: { userId: user.firebaseUid, status: "ACTIVE" },
          select: { churchId: true },
          orderBy: { createdAt: "desc" },
        });

        if (membershipByFirebase?.churchId) {
          churchId = membershipByFirebase.churchId;
          await (this.prisma as any).user.update({
            where: { id: userId },
            data: { activeChurchId: churchId },
          });
        }
      } else if (activeMembership?.churchId) {
        churchId = activeMembership.churchId;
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

    const membership = await (this.prisma as any).churchMember.findFirst({
      where: { churchId, userId, status: "ACTIVE" },
      select: { id: true, churchId: true, userId: true },
    });

    const membershipFinal =
      membership ??
      (user.firebaseUid
        ? await (this.prisma as any).churchMember.findFirst({
          where: { churchId, userId: user.firebaseUid, status: "ACTIVE" },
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

  // ─── resolveMemberIdInActiveChurch ──────────────────────────────────────────

  async resolveMemberIdInActiveChurch(
    userId: string,
    churchId: string,
  ): Promise<string | null> {
    this.log("resolveMemberIdInActiveChurch: input", { userId, churchId });

    const user = await (this.prisma as any).user.findUnique({
      where: { id: userId },
      select: { id: true, firebaseUid: true },
    });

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

  // ─── getMe ──────────────────────────────────────────────────────────────────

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

    if (!user) throw new NotFoundException("Usuário não encontrado.");

    // ── Resolve o vínculo ATIVO na igreja ativa ────────────────────────────
    // O activeChurchId só é devolvido quando o usuário tem vínculo ACTIVE nela.
    // Se ele foi bloqueado ou removido, procuramos outra igreja ativa; se não
    // houver, o activeChurchId é limpo para o app mandar ao portão de igreja.
    const memberSelect = {
      role: true,
      status: true,
      churchId: true,
      extraPermissions: true,
    };
    const userIds = [userId, ...(user.firebaseUid ? [user.firebaseUid] : [])];

    const previousChurchId = (user as any).activeChurchId as string | null;

    let membership = previousChurchId
      ? await (this.prisma as any).churchMember.findFirst({
        where: {
          userId: { in: userIds },
          churchId: previousChurchId,
          status: "ACTIVE",
        },
        select: memberSelect,
      })
      : null;

    if (!membership) {
      membership = await (this.prisma as any).churchMember.findFirst({
        where: { userId: { in: userIds }, status: "ACTIVE" },
        select: memberSelect,
        orderBy: { createdAt: "desc" },
      });
    }

    const resolvedChurchId = membership?.churchId ?? null;

    if (resolvedChurchId !== previousChurchId) {
      await (this.prisma as any).user.update({
        where: { id: userId },
        data: { activeChurchId: resolvedChurchId },
      });
      (user as any).activeChurchId = resolvedChurchId;
    }

    // ── Solicitações pendentes e bloqueio (para o portão de igreja) ─────────
    const churchSelect = {
      id: true,
      name: true,
      city: true,
      state: true,
      logoUrl: true,
      requiresApproval: true,
      isPublic: true,
    };

    const pendingRows = resolvedChurchId
      ? []
      : await (this.prisma as any).churchMember.findMany({
        where: { userId: { in: userIds }, status: "PENDING" },
        select: { createdAt: true, church: { select: churchSelect } },
        orderBy: { createdAt: "desc" },
      });

    const blockedRow =
      !resolvedChurchId && !pendingRows.length
        ? await (this.prisma as any).churchMember.findFirst({
          where: { userId: { in: userIds }, status: "BLOCKED" },
          select: { church: { select: churchSelect } },
          orderBy: { updatedAt: "desc" },
        })
        : null;

    const pendingChurches = pendingRows.map((row: any) => ({
      ...row.church,
      requestedAt: row.createdAt,
    }));

    const accessStatus = resolvedChurchId
      ? "ACTIVE"
      : pendingChurches.length
        ? "PENDING"
        : blockedRow
          ? "BLOCKED"
          : "NO_CHURCH";

    this.log("getMe: access resolved", {
      accessStatus,
      activeChurchId: resolvedChurchId,
      membership,
    });

    // Plano sem anúncios da igreja ativa
    const adsChurchId = resolvedChurchId;
    const adsChurch = adsChurchId
      ? await (this.prisma as any).church.findUnique({
        where: { id: adsChurchId },
        select: { adFree: true, adFreeUntil: true },
      })
      : null;
    const adFree = isAdFreeActive(adsChurch);

    return {
      ...user,
      consent: await this.getConsent(userId),
      membership: membership ?? null,
      // Só controla a exibição do painel no app; as rotas conferem de novo.
      isPlatformAdmin: isPlatformAdmin(user.email),
      ads: {
        showAds: !adFree,
        adFree,
        adFreeUntil: adFree ? adsChurch?.adFreeUntil ?? null : null,
      },
      accessStatus,
      pendingChurches,
      blockedChurch: blockedRow?.church ?? null,
    };
  }

  // ─── Aceite da política e dos termos ────────────────────────────────────────
  // A versão é a data de vigência publicada no site. Mudar o valor pede um novo
  // aceite a todos. TERMS_VERSION troca a versão sem novo código e, vazia,
  // desliga o aceite: consent fica null e o app e o site não pedem nada.

  private termsVersion() {
    return (process.env.TERMS_VERSION ?? "2026-12-31").trim();
  }

  private async getConsent(userId: string) {
    const version = this.termsVersion();
    if (!version) return null;
    const row = await this.prisma.userConsent.findUnique({
      where: { userId_version: { userId, version } },
      select: { acceptedAt: true },
    });
    return { version, acceptedAt: row?.acceptedAt ?? null };
  }

  async acceptTerms(userId: string, version: string) {
    const current = this.termsVersion();
    if (!current || version !== current) {
      throw new BadRequestException(
        "Os termos foram atualizados. Abra o app de novo para ler a versão atual.",
      );
    }
    // Repetir o aceite mantém a data do primeiro.
    const row = await this.prisma.userConsent.upsert({
      where: { userId_version: { userId, version } },
      create: { userId, version },
      update: {},
      select: { version: true, acceptedAt: true },
    });
    return row;
  }

  // ─── updateMe ───────────────────────────────────────────────────────────────

  async updateMe(userId: string, data: any) {
    this.log("updateMe: start", { userId, data });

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

    if (Object.keys(payload).length === 0) return this.getMe(userId);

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

  // ─── getChurchMembers ────────────────────────────────────────────────────────

  async getChurchMembers(userId: string) {
    this.log("getChurchMembers: start userId", userId);

    const churchId = await this.requireActiveChurch(userId);
    this.log("getChurchMembers: active churchId", churchId);

    const churchMembers = await (this.prisma as any).churchMember.findMany({
      where: { churchId, status: "ACTIVE" },
      select: {
        id: true,
        churchId: true,
        userId: true,
        role: true,
        status: true,
        extraPermissions: true,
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

    const userIdsSeen = new Set<string>();
    const result: any[] = [];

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
        extraPermissions: cm.extraPermissions ?? {},
        status: cm.status || "ACTIVE",
      });
    }

    for (const lm of legacyMembers) {
      const uid = lm.userId;
      if (uid && userIdsSeen.has(uid)) continue;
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
        extraPermissions: {},
        status: "ACTIVE",
      });
    }

    result.sort((a, b) =>
      String(a.name).localeCompare(String(b.name), "pt-BR"),
    );

    this.log("getChurchMembers: final count", result.length);
    return result;
  }

  // ─── getMyMinistries ─────────────────────────────────────────────────────────

  // ─── getMyMinistries ─────────────────────────────────────────────────────────

  async getMyMinistries(userId: string) {
    const churchId = await this.requireActiveChurch(userId);

    this.log("getMyMinistries: using churchId", churchId);

    const me = await this.prisma.user.findUnique({
      where: {
        id: userId,
      },
      select: {
        id: true,
        firebaseUid: true,
      },
    });

    if (!me) {
      this.log("getMyMinistries: user not found", userId);
      return [];
    }

    const possibleUserIds = Array.from(
      new Set(
        [
          userId,
          me.id,
          me.firebaseUid,
        ].filter(
          (value): value is string =>
            typeof value === "string" && value.trim().length > 0,
        ),
      ),
    );

    const links = await this.prisma.ministryMember.findMany({
      where: {
        ministry: {
          churchId,
        },
        userId: {
          in: possibleUserIds,
        },
      },
      include: {
        ministry: true,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    this.log("getMyMinistries: links fetched", links.length);

    return links.map((link) => ({
      id: link.ministry.id,
      ministryId: link.ministry.id,
      name: link.ministry.name || "Ministério",
      description: link.ministry.description || null,
      color: link.ministry.color || null,
      icon: link.ministry.icon || null,
      templateKey: link.ministry.templateKey || null,
      customTypeLabel: link.ministry.customTypeLabel || null,

      role: link.roleName || "MEMBER",
      roleName: link.roleName || "MEMBER",

      status: "ACTIVE",
      linkId: link.id,
      createdAt: link.createdAt,
    }));
  }
  // ─── getMyLeaderCells ────────────────────────────────────────────────────────

  async getMyLeaderCells(userId: string) {
    const churchId = await this.requireActiveChurch(userId);
    const myMemberId = await this.resolveMemberIdInActiveChurch(userId, churchId);

    this.log("getMyLeaderCells: myMemberId", myMemberId);

    if (!myMemberId) return { leaderCells: [], viceLeaderCells: [] };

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

  // ─── getMyDashboard ──────────────────────────────────────────────────────────

  async getMyDashboard(userId: string) {
    this.log("getMyDashboard: start userId", userId);

    const churchId = await this.requireActiveChurch(userId);
    this.log("getMyDashboard: active churchId", churchId);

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

  // ─── getMemberFull ───────────────────────────────────────────────────────────

  async getMemberFull(requesterId: string, targetUserId: string) {
    const requester = await (this.prisma as any).user.findUnique({
      where: { id: requesterId },
      select: { activeChurchId: true },
    });

    const activeChurchId = requester?.activeChurchId as string | null;
    if (!activeChurchId) throw new ForbiddenException("Sem igreja ativa.");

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
      select: {
        role: true,
        status: true,
        extraPermissions: true,
      },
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
      extraPermissions: (targetMembership.extraPermissions as Record<string, boolean>) ?? {},
    };
  }

  // ─── loadManagedMember ───────────────────────────────────────────────────────
  // Confere se quem pede é ADMIN ou OWNER e acha o vínculo do membro na igreja ativa.

  private async loadManagedMember(
    requesterId: string,
    targetUserId: string,
  ): Promise<{
    churchId: string;
    requesterRole: string;
    targetMembership: { id: string; role: string; userId: string };
  }> {
    // 1. Resolve a igreja ativa do requester
    const requester = await (this.prisma as any).user.findUnique({
      where: { id: requesterId },
      select: { activeChurchId: true, firebaseUid: true },
    });

    const churchId = requester?.activeChurchId as string | null;
    if (!churchId) throw new ForbiddenException("Sem igreja ativa.");

    // 2. Verifica role do requester (com fallback por firebaseUid)
    const requesterMembership = await (this.prisma as any).churchMember.findFirst({
      where: { userId: requesterId, churchId, status: "ACTIVE" },
      select: { role: true },
    });

    const requesterRole: string | null =
      requesterMembership?.role ??
      (requester?.firebaseUid
        ? (await (this.prisma as any).churchMember.findFirst({
          where: { userId: requester.firebaseUid, churchId, status: "ACTIVE" },
          select: { role: true },
        }))?.role ?? null
        : null);

    this.log("loadManagedMember: requesterRole", requesterRole);

    if (!requesterRole || !MANAGER_ROLES.includes(requesterRole)) {
      throw new ForbiddenException(
        "Apenas administradores e responsáveis podem alterar permissões.",
      );
    }

    // 3. Busca o vínculo do target na mesma igreja
    // O targetUserId pode ser:
    //   a) userId do ChurchMember/User   → busca direta
    //   b) id do Member (tabela legada)  → resolve o userId via Member e tenta de novo

    let targetMembership = await (this.prisma as any).churchMember.findFirst({
      where: { userId: targetUserId, churchId, status: "ACTIVE" },
      select: { id: true, role: true, userId: true },
    });

    // Fallback: tenta resolver como Member.id (tabela legada)
    if (!targetMembership) {
      const legacyMember = await (this.prisma as any).member.findFirst({
        where: { id: targetUserId, churchId },
        select: { userId: true },
      });

      if (legacyMember?.userId) {
        this.log("loadManagedMember: resolving via legacy Member.userId", legacyMember.userId);
        targetMembership = await (this.prisma as any).churchMember.findFirst({
          where: { userId: legacyMember.userId, churchId, status: "ACTIVE" },
          select: { id: true, role: true, userId: true },
        });
      }
    }

    if (!targetMembership) {
      throw new NotFoundException("Membro não encontrado nesta igreja.");
    }

    return { churchId, requesterRole, targetMembership };
  }

  // ─── updateMember ────────────────────────────────────────────────────────────

  async updateMember(requesterId: string, targetUserId: string, dto: UpdateMemberDto) {
    const { requesterRole, targetMembership } = await this.loadManagedMember(
      requesterId,
      targetUserId,
    );

    if (requesterRole === "ADMIN" && targetMembership.role === "OWNER") {
      throw new ForbiddenException(
        "Apenas o responsável pode alterar os dados de outro responsável.",
      );
    }

    // O app responde "Dados salvos" para o formulário todo, então o que não pode
    // ser gravado é recusado com explicação, e não ignorado.
    if (dto.status === "INACTIVE") {
      throw new BadRequestException(
        "Não é possível inativar um membro por esta tela.",
      );
    }
    if (dto.notes?.trim()) {
      throw new BadRequestException(
        "As observações internas ainda não podem ser salvas. Apague o texto e salve de novo.",
      );
    }

    const userId = targetMembership.userId;
    const current = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        email: true, name: true, phone: true,
        street: true, number: true, neighborhood: true, city: true,
      },
    });
    if (!current) throw new NotFoundException("Usuário não encontrado.");

    const sameEmail = (v?: string | null) => (v ?? "").trim().toLowerCase();
    if (dto.email && sameEmail(dto.email) !== sameEmail(current.email)) {
      throw new BadRequestException(
        "O e-mail é o login da pessoa e não pode ser alterado por aqui.",
      );
    }

    const changes: Record<string, string> = {};
    for (const key of ["name", "phone", "street", "number", "neighborhood", "city"] as const) {
      const value = dto[key];
      if (value !== undefined && value !== null && value !== (current[key] ?? "")) {
        changes[key] = value;
      }
    }

    // O cargo vem primeiro: se for recusado, nada é gravado. Sem mudança de cargo,
    // as permissões extras da pessoa são mantidas.
    if (dto.role && dto.role !== targetMembership.role) {
      await this.updateMemberPermissions(requesterId, userId, { role: dto.role });
    }

    if (Object.keys(changes).length > 0) {
      await this.prisma.user.update({ where: { id: userId }, data: changes });
    }

    return this.getMemberFull(requesterId, userId);
  }

  // ─── updateMemberPermissions ─────────────────────────────────────────────────

  async updateMemberPermissions(
    requesterId: string,
    targetUserId: string,
    data: { role: string; extraPermissions?: Record<string, boolean> },
  ): Promise<{ success: true; role: string; extraPermissions: Record<string, boolean> }> {
    this.log("updateMemberPermissions: start", { requesterId, targetUserId, data });

    // 1 a 3. Igreja ativa, role de quem pede e vínculo do membro
    const { churchId, requesterRole, targetMembership } =
      await this.loadManagedMember(requesterId, targetUserId);

    // 4. Proteção hierárquica
    const requesterWeight = ROLE_WEIGHT[requesterRole] ?? 0;
    const targetWeight = ROLE_WEIGHT[targetMembership.role as string] ?? 0;
    const newWeight = ROLE_WEIGHT[data.role] ?? 0;

    // Não deixa a igreja sem responsável (OWNER)
    if (targetMembership.role === "OWNER" && data.role !== "OWNER") {
      const owners = await (this.prisma as any).churchMember.count({
        where: { churchId, role: "OWNER", status: "ACTIVE" },
      });
      if (owners <= 1) {
        throw new ForbiddenException(
          "A igreja precisa ter pelo menos um responsável. Promova outra pessoa antes de alterar este acesso.",
        );
      }
    }

    // ADMIN não pode mexer em OWNER nem promover a OWNER
    if (requesterRole === "ADMIN" && (targetWeight >= 4 || newWeight >= 4)) {
      throw new ForbiddenException(
        "Apenas o responsável pode alterar permissões de outro responsável ou promover alguém a esse nível.",
      );
    }

    // Ninguém promove acima do seu próprio nível
    if (newWeight > requesterWeight) {
      throw new ForbiddenException(
        "Você não pode conceder um nível de acesso superior ao seu próprio.",
      );
    }

    // 5. Sanitiza extraPermissions (whitelist de chaves conhecidas)
    const sanitizedExtras: Record<string, boolean> = {};
    if (data.extraPermissions && typeof data.extraPermissions === "object") {
      for (const [key, val] of Object.entries(data.extraPermissions)) {
        if (ALLOWED_PERM_KEYS.has(key) && typeof val === "boolean") {
          sanitizedExtras[key] = val;
        }
      }
    }

    // 6. Persiste no banco
    const updated = await (this.prisma as any).churchMember.update({
      where: { id: targetMembership.id },
      data: {
        role: data.role,
        extraPermissions: Object.keys(sanitizedExtras).length > 0
          ? sanitizedExtras
          : null,
      },
      select: { role: true, extraPermissions: true },
    });

    this.log("updateMemberPermissions: updated", updated);

    return {
      success: true,
      role: updated.role as string,
      extraPermissions: (updated.extraPermissions as Record<string, boolean>) ?? {},
    };
  }

  // ─── deleteAccount ───────────────────────────────────────────────────────────
  // Exclusão de conta pedida pelo próprio usuário (exigência da Google Play / LGPD).
  // 1. Bloqueia se ele for o único responsável (OWNER) de uma igreja com outros membros.
  // 2. Apaga os dados pessoais no banco (vínculos, push, notificações) e desvincula
  //    o que ele criou (eventos, avisos, escalas), que continuam pertencendo à igreja.
  // 3. Remove os arquivos enviados por ele e o login no Firebase.

  async deleteAccount(userId: string): Promise<{ success: true }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, firebaseUid: true },
    });
    if (!user) throw new NotFoundException("Usuário não encontrado.");

    const ownerships = await this.prisma.churchMember.findMany({
      where: { userId, role: "OWNER", status: "ACTIVE" },
      select: { churchId: true, church: { select: { name: true } } },
    });

    for (const o of ownerships) {
      const [otherOwners, otherMembers] = await Promise.all([
        this.prisma.churchMember.count({
          where: { churchId: o.churchId, role: "OWNER", status: "ACTIVE", NOT: { userId } },
        }),
        this.prisma.churchMember.count({
          where: { churchId: o.churchId, status: "ACTIVE", NOT: { userId } },
        }),
      ]);
      if (otherOwners === 0 && otherMembers > 0) {
        throw new ForbiddenException(
          `Você é o único responsável pela igreja "${o.church?.name ?? ""}". Promova outra pessoa a responsável antes de excluir sua conta.`,
        );
      }
    }

    await this.prisma.$transaction([
      this.prisma.event.updateMany({ where: { createdById: userId }, data: { createdById: null } }),
      this.prisma.newsPost.updateMany({ where: { createdById: userId }, data: { createdById: null } }),
      this.prisma.schedule.updateMany({ where: { createdById: userId }, data: { createdById: null } }),
      this.prisma.cellMeeting.updateMany({ where: { createdById: userId }, data: { createdById: null } }),
      this.prisma.repertoire.updateMany({ where: { createdById: userId }, data: { createdById: null } }),
      this.prisma.song.updateMany({ where: { createdById: userId }, data: { createdById: null } }),
      // Cadastro no rol da igreja: mantém o histórico de presença, sem dados pessoais.
      this.prisma.member.updateMany({
        where: { userId },
        data: { userId: null, fullName: "Membro removido", phone: null, photoUrl: null, status: "INACTIVE" },
      }),
      this.prisma.user.delete({ where: { id: userId } }),
    ]);

    try {
      await this.files.deleteUserFiles(userId);
    } catch (e) {
      console.error("[UsersService] deleteAccount: falha ao remover arquivos", userId, e);
    }

    try {
      initFirebaseAdmin();
      await admin.auth().deleteUser(user.firebaseUid);
    } catch (e: any) {
      if (e?.code !== "auth/user-not-found") {
        console.error("[UsersService] deleteAccount: falha ao remover login no Firebase", userId, e);
      }
    }

    return { success: true };
  }
}
