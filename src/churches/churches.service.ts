import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, ChurchMemberStatus, ChurchRole } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { NotificationsService } from "../notifications/notifications.service";
import { CreateChurchDto } from "./dto/create-church.dto";
import { UpdateChurchProfileDto } from "./dto/update-church-profile.dto";
import { UpdateTerminologyDto } from "./dto/update-terminology.dto";
import { UpdateGivingDto } from "./dto/update-giving.dto";
import { buildGivingInfo, buildGivingResponse, normalizePixKey, PixKeyType } from "./giving";

// ─── Terminologia padrão — usada como fallback quando a chave não está salva ──
const TERMINOLOGY_DEFAULTS: Record<string, string> = {
  cell:        "Células",
  cellMeeting: "Reunião",
  cellLeader:  "Líder",
  ministry:    "Ministério",
  member:      "Membro",
  news:        "Avisos",
  schedule:    "Escala",
  pastor:      "Pastor",
};

// Conjunto de chaves aceitas — qualquer outra chave é ignorada silenciosamente
const TERMINOLOGY_ALLOWED_KEYS = new Set(Object.keys(TERMINOLOGY_DEFAULTS));

@Injectable()
export class ChurchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) { }

  // Avisa os admins (OWNER/ADMIN) sobre um pedido de entrada ou um novo membro.
  // Fire-and-forget: falha de notificação nunca derruba a entrada na igreja.
  private notifyAdminsAboutJoin(
    church: { id: string; name: string },
    userId: string,
    status: ChurchMemberStatus,
  ): void {
    this.prisma.user
      .findUnique({ where: { id: userId }, select: { name: true, email: true } })
      .then((u) => {
        const who = u?.name?.trim() || u?.email || "Uma pessoa";
        const pending = status === ChurchMemberStatus.PENDING;
        return this.notifications.notifyAdmins(church.id, {
          type: "MEMBER_JOIN",
          title: pending ? "Novo pedido de entrada" : "Novo membro na igreja",
          body: pending
            ? `${who} pediu para entrar em ${church.name}.`
            : `${who} entrou em ${church.name}.`,
          refType: pending ? "church_pending" : "member",
          refId: pending ? church.id : userId,
        });
      })
      .catch((err) =>
        console.error("[ChurchesService] notifyAdminsAboutJoin =>", err?.message),
      );
  }

  // ===========================================================================
  // HELPERS
  // ===========================================================================

  private normalizeText(value?: string | null) {
    const text = String(value ?? "").trim();
    return text.length > 0 ? text : null;
  }

  private normalizeOptionalString(value?: string | null) {
    const text = String(value ?? "").trim();
    return text.length > 0 ? text : null;
  }

  private normalizeBoolean(value: unknown, fallback: boolean) {
    if (typeof value === "boolean") return value;
    return fallback;
  }

  private slugify(input: string) {
    return String(input || "")
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");
  }

  private async ensureUserExists(userId: string) {
    if (!userId) {
      throw new ForbiddenException("Usuário não autenticado.");
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        activeChurchId: true,
      },
    });

    if (!user) {
      throw new NotFoundException(
        "Usuário autenticado não encontrado no banco. Verifique se o usuário do Firebase está sendo criado/sincronizado na tabela User.",
      );
    }

    return user;
  }

  private async ensureChurchExists(churchId: string) {
    const church = await this.prisma.church.findUnique({
      where: { id: churchId },
      select: {
        id: true,
        name: true,
        slug: true,
        acceptingMembers: true,
        requiresApproval: true,
        isPublic: true,
      },
    });

    if (!church) {
      throw new NotFoundException("Igreja não encontrada.");
    }

    return church;
  }

  private async ensureActiveMember(churchId: string, userId: string) {
    const membership = await this.prisma.churchMember.findUnique({
      where: {
        churchId_userId: {
          churchId,
          userId,
        },
      },
      select: {
        id: true,
        churchId: true,
        userId: true,
        role: true,
        status: true,
      },
    });

    if (!membership || membership.status !== ChurchMemberStatus.ACTIVE) {
      throw new ForbiddenException("Você não tem acesso a esta igreja.");
    }

    return membership;
  }

  private async ensureAdmin(churchId: string, userId: string) {
    const me = await this.ensureActiveMember(churchId, userId);

    const allowedRoles = new Set<ChurchRole>([
      ChurchRole.OWNER,
      ChurchRole.ADMIN,
    ]);

    if (!allowedRoles.has(me.role)) {
      throw new ForbiddenException(
        "Apenas OWNER/ADMIN pode realizar esta ação.",
      );
    }

    return me;
  }

  private async generateUniqueSlug(input: string) {
    const slugBase = this.slugify(input) || "igreja";

    let slug = slugBase;
    let index = 1;

    while (true) {
      const exists = await this.prisma.church.findUnique({
        where: { slug },
        select: { id: true },
      });

      if (!exists) return slug;

      index += 1;
      slug = `${slugBase}-${index}`;

      if (index > 50) {
        throw new ConflictException("Não foi possível gerar um slug único.");
      }
    }
  }

  private handlePrismaError(error: unknown, fallbackMessage: string): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        throw new ConflictException(
          "Já existe um registro com estes dados. Verifique os campos únicos.",
        );
      }

      if (error.code === "P2025") {
        throw new NotFoundException(
          "Registro relacionado não encontrado no banco.",
        );
      }
    }

    console.error("🔥 [ChurchesService] erro inesperado =>", error);

    throw new InternalServerErrorException(fallbackMessage);
  }

  // ─── Helper interno: monta o objeto de terminologia completo ───────────────
  // Recebe o valor bruto do campo Json? do Prisma e retorna sempre todos os
  // 8 campos, substituindo os ausentes pelo valor padrão.
  private buildTerminologyResponse(raw: unknown): Record<string, string> {
    const saved = (raw && typeof raw === "object" ? raw : {}) as Record<string, string>;

    return Object.fromEntries(
      Array.from(TERMINOLOGY_ALLOWED_KEYS).map((key) => [
        key,
        typeof saved[key] === "string" && saved[key].trim()
          ? saved[key].trim()
          : TERMINOLOGY_DEFAULTS[key],
      ])
    );
  }

  // ===========================================================================
  // CREATE
  // ===========================================================================

  async create(dto: CreateChurchDto, userId: string) {
    try {
      console.log("🟦 [ChurchesService.create] input =>", {
        dto,
        userId,
      });

      await this.ensureUserExists(userId);

      const name = this.normalizeText(dto?.name);

      if (!name) {
        throw new BadRequestException("Nome da igreja é obrigatório.");
      }

      const slug = await this.generateUniqueSlug(dto?.slug || name);

      const city = this.normalizeOptionalString((dto as any)?.city);
      const state = this.normalizeOptionalString((dto as any)?.state);

      const isPublic = this.normalizeBoolean((dto as any)?.isPublic, true);
      const requiresApproval = this.normalizeBoolean(
        (dto as any)?.requiresApproval,
        false,
      );
      const acceptingMembers = this.normalizeBoolean(
        (dto as any)?.acceptingMembers,
        true,
      );

      const result = await this.prisma.$transaction(async (tx) => {
        const church = await tx.church.create({
          data: {
            name,
            slug,
            city,
            state,
            isPublic,
            requiresApproval,
            acceptingMembers,
          },
          select: {
            id: true,
            name: true,
            slug: true,
            logoUrl: true,
            city: true,
            state: true,
            isPublic: true,
            requiresApproval: true,
            acceptingMembers: true,
            createdAt: true,
            updatedAt: true,
          },
        });

        const membership = await tx.churchMember.create({
          data: {
            churchId: church.id,
            userId,
            role: ChurchRole.OWNER,
            status: ChurchMemberStatus.ACTIVE,
          },
          select: {
            id: true,
            churchId: true,
            userId: true,
            role: true,
            status: true,
            createdAt: true,
          },
        });

        await tx.user.update({
          where: { id: userId },
          data: {
            activeChurchId: church.id,
          },
        });

        return {
          ...church,
          myRole: membership.role,
          myStatus: membership.status,
        };
      });

      console.log("🟩 [ChurchesService.create] created =>", result);

      return result;
    } catch (error) {
      if (
        error instanceof BadRequestException ||
        error instanceof ConflictException ||
        error instanceof ForbiddenException ||
        error instanceof NotFoundException
      ) {
        throw error;
      }

      this.handlePrismaError(error, "Erro ao criar igreja.");
    }
  }

  // ===========================================================================
  // MINHAS IGREJAS
  // ===========================================================================

  async myChurches(userId: string) {
    try {
      await this.ensureUserExists(userId);

      const memberships = await this.prisma.churchMember.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        select: {
          role: true,
          status: true,
          createdAt: true,
          church: {
            select: {
              id: true,
              name: true,
              slug: true,
              logoUrl: true,
              city: true,
              state: true,
              isPublic: true,
              requiresApproval: true,
              acceptingMembers: true,
              createdAt: true,
              updatedAt: true,
            },
          },
        },
      });

      return memberships.map((membership) => ({
        ...membership.church,
        myRole: membership.role,
        myStatus: membership.status,
        memberSince: membership.createdAt,
      }));
    } catch (error) {
      if (
        error instanceof ForbiddenException ||
        error instanceof NotFoundException
      ) {
        throw error;
      }

      this.handlePrismaError(error, "Erro ao buscar minhas igrejas.");
    }
  }

  // ===========================================================================
  // LISTA PÚBLICA
  // ===========================================================================

  async listPublic(q?: string) {
    try {
      const term = String(q || "").trim();

      return this.prisma.church.findMany({
        where: {
          isPublic: true,
          ...(term
            ? {
              OR: [
                {
                  name: {
                    contains: term,
                    mode: Prisma.QueryMode.insensitive,
                  },
                },
                {
                  city: {
                    contains: term,
                    mode: Prisma.QueryMode.insensitive,
                  },
                },
                {
                  state: {
                    contains: term,
                    mode: Prisma.QueryMode.insensitive,
                  },
                },
              ],
            }
            : {}),
        },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          name: true,
          slug: true,
          logoUrl: true,
          city: true,
          state: true,
          requiresApproval: true,
          acceptingMembers: true,
          createdAt: true,
        },
        take: 50,
      });
    } catch (error) {
      this.handlePrismaError(error, "Erro ao listar igrejas públicas.");
    }
  }

  // ===========================================================================
  // ENTRAR NA IGREJA
  // ===========================================================================

  async join(churchId: string, userId: string) {
    try {
      await this.ensureUserExists(userId);

      const church = await this.ensureChurchExists(churchId);

      const existingMembership = await this.prisma.churchMember.findUnique({
        where: {
          churchId_userId: {
            churchId,
            userId,
          },
        },
        select: {
          id: true,
          churchId: true,
          userId: true,
          role: true,
          status: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      if (existingMembership?.status === ChurchMemberStatus.BLOCKED) {
        throw new ForbiddenException(
          "Sua participação nesta igreja está bloqueada.",
        );
      }

      if (existingMembership?.status === ChurchMemberStatus.ACTIVE) {
        await this.prisma.user.update({
          where: { id: userId },
          data: {
            activeChurchId: churchId,
          },
        });

        return existingMembership;
      }

      if (existingMembership?.status === ChurchMemberStatus.PENDING) {
        return existingMembership;
      }

      if (!church.acceptingMembers) {
        throw new ForbiddenException(
          "Esta igreja não está aceitando membros.",
        );
      }

      const status = church.requiresApproval
        ? ChurchMemberStatus.PENDING
        : ChurchMemberStatus.ACTIVE;

      const membership = await this.prisma.churchMember.create({
        data: {
          churchId,
          userId,
          role: ChurchRole.MEMBER,
          status,
        },
        select: {
          id: true,
          churchId: true,
          userId: true,
          role: true,
          status: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      if (membership.status === ChurchMemberStatus.ACTIVE) {
        await this.prisma.user.update({
          where: { id: userId },
          data: {
            activeChurchId: churchId,
          },
        });
      }

      this.notifyAdminsAboutJoin(church, userId, membership.status);

      return membership;
    } catch (error) {
      if (
        error instanceof ForbiddenException ||
        error instanceof NotFoundException
      ) {
        throw error;
      }

      this.handlePrismaError(error, "Erro ao entrar na igreja.");
    }
  }

  // ===========================================================================
  // ENTRAR POR CÓDIGO (código = slug da igreja; funciona para igrejas privadas)
  // ===========================================================================

  async joinByCode(code: string, userId: string) {
    const normalized = String(code || "").trim().toLowerCase();

    if (!normalized) {
      throw new BadRequestException("Informe o código da igreja.");
    }

    const church = await this.prisma.church.findFirst({
      where: { OR: [{ slug: normalized }, { id: String(code).trim() }] },
      select: {
        id: true,
        name: true,
        city: true,
        state: true,
        logoUrl: true,
        isPublic: true,
        requiresApproval: true,
      },
    });

    if (!church) {
      throw new NotFoundException("Nenhuma igreja encontrada com esse código.");
    }

    const membership = await this.join(church.id, userId);

    return { ...membership, church };
  }

  // ===========================================================================
  // CANCELAR A PRÓPRIA SOLICITAÇÃO PENDENTE
  // ===========================================================================

  async cancelJoinRequest(churchId: string, userId: string) {
    const membership = await this.prisma.churchMember.findUnique({
      where: { churchId_userId: { churchId, userId } },
      select: { status: true },
    });

    if (!membership || membership.status !== ChurchMemberStatus.PENDING) {
      throw new NotFoundException("Nenhuma solicitação pendente nesta igreja.");
    }

    await this.prisma.churchMember.delete({
      where: { churchId_userId: { churchId, userId } },
    });

    return { ok: true };
  }

  // ===========================================================================
  // PENDENTES
  // ===========================================================================

  async listPending(churchId: string, requesterId: string) {
    try {
      await this.ensureAdmin(churchId, requesterId);

      const rows = await this.prisma.churchMember.findMany({
        where: {
          churchId,
          status: ChurchMemberStatus.PENDING,
        },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          role: true,
          status: true,
          createdAt: true,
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

      return rows.map((row) => ({
        id: row.id,
        createdAt: row.createdAt,
        role: row.role,
        status: row.status,
        user: row.user,
      }));
    } catch (error) {
      if (
        error instanceof ForbiddenException ||
        error instanceof NotFoundException
      ) {
        throw error;
      }

      this.handlePrismaError(error, "Erro ao listar membros pendentes.");
    }
  }

  // ===========================================================================
  // APROVAR MEMBRO
  // ===========================================================================

  async approveMember(
    churchId: string,
    targetUserId: string,
    requesterId: string,
  ) {
    try {
      await this.ensureAdmin(churchId, requesterId);
      await this.ensureUserExists(targetUserId);

      const membership = await this.prisma.churchMember.findUnique({
        where: {
          churchId_userId: {
            churchId,
            userId: targetUserId,
          },
        },
        select: {
          id: true,
          status: true,
        },
      });

      if (!membership) {
        throw new NotFoundException("Solicitação de membro não encontrada.");
      }

      if (membership.status === ChurchMemberStatus.BLOCKED) {
        throw new ForbiddenException(
          "Este membro está bloqueado e não pode ser aprovado diretamente.",
        );
      }

      const updated = await this.prisma.churchMember.update({
        where: {
          churchId_userId: {
            churchId,
            userId: targetUserId,
          },
        },
        data: {
          status: ChurchMemberStatus.ACTIVE,
        },
        select: {
          id: true,
          churchId: true,
          userId: true,
          role: true,
          status: true,
          updatedAt: true,
        },
      });

      await this.prisma.user.update({
        where: { id: targetUserId },
        data: {
          activeChurchId: churchId,
        },
      });

      if (membership.status === ChurchMemberStatus.PENDING) {
        this.prisma.church
          .findUnique({ where: { id: churchId }, select: { name: true } })
          .then((church) =>
            this.notifications.createOne({
              userId: targetUserId,
              churchId,
              type: "SYSTEM",
              title: "Seu acesso foi aprovado",
              body: church?.name
                ? `Bem-vindo(a) a ${church.name}! Toque para abrir o app.`
                : "Bem-vindo(a)! Toque para abrir o app.",
              refType: "church_approved",
              refId: churchId,
            }),
          )
          .catch((err) =>
            console.error("[ChurchesService] notify approval =>", err?.message),
          );
      }

      return updated;
    } catch (error) {
      if (
        error instanceof ForbiddenException ||
        error instanceof NotFoundException
      ) {
        throw error;
      }

      this.handlePrismaError(error, "Erro ao aprovar membro.");
    }
  }

  // ===========================================================================
  // REJEITAR MEMBRO
  // ===========================================================================

  async rejectMember(
    churchId: string,
    targetUserId: string,
    requesterId: string,
  ) {
    try {
      await this.ensureAdmin(churchId, requesterId);

      const membership = await this.prisma.churchMember.findUnique({
        where: {
          churchId_userId: {
            churchId,
            userId: targetUserId,
          },
        },
        select: {
          id: true,
          status: true,
        },
      });

      if (!membership) {
        throw new NotFoundException("Solicitação de membro não encontrada.");
      }

      if (membership.status === ChurchMemberStatus.BLOCKED) {
        throw new ForbiddenException(
          "Este membro está bloqueado e não pode ser rejeitado por esta ação.",
        );
      }

      await this.prisma.churchMember.delete({
        where: {
          churchId_userId: {
            churchId,
            userId: targetUserId,
          },
        },
      });

      return { ok: true };
    } catch (error) {
      if (
        error instanceof ForbiddenException ||
        error instanceof NotFoundException
      ) {
        throw error;
      }

      this.handlePrismaError(error, "Erro ao rejeitar membro.");
    }
  }

  // ===========================================================================
  // BLOQUEAR MEMBRO
  // ===========================================================================

  async blockMember(
    churchId: string,
    targetUserId: string,
    requesterId: string,
  ) {
    try {
      const requester = await this.ensureAdmin(churchId, requesterId);

      if (targetUserId === requesterId) {
        throw new ForbiddenException("Você não pode bloquear a si mesmo.");
      }

      const targetMembership = await this.prisma.churchMember.findUnique({
        where: {
          churchId_userId: {
            churchId,
            userId: targetUserId,
          },
        },
        select: {
          id: true,
          role: true,
          status: true,
        },
      });

      if (!targetMembership) {
        throw new NotFoundException("Membro não encontrado nesta igreja.");
      }

      if (
        targetMembership.role === ChurchRole.OWNER &&
        requester.role !== ChurchRole.OWNER
      ) {
        throw new ForbiddenException(
          "Apenas outro OWNER pode bloquear um OWNER.",
        );
      }

      // Tira a igreja ativa do membro bloqueado para que o app não o deixe entrar.
      await this.prisma.user.updateMany({
        where: { id: targetUserId, activeChurchId: churchId },
        data: { activeChurchId: null },
      });

      const updated = await this.prisma.churchMember.update({
        where: {
          churchId_userId: {
            churchId,
            userId: targetUserId,
          },
        },
        data: {
          status: ChurchMemberStatus.BLOCKED,
        },
        select: {
          id: true,
          churchId: true,
          userId: true,
          role: true,
          status: true,
          updatedAt: true,
        },
      });

      return updated;
    } catch (error) {
      if (
        error instanceof ForbiddenException ||
        error instanceof NotFoundException
      ) {
        throw error;
      }

      this.handlePrismaError(error, "Erro ao bloquear membro.");
    }
  }

  // ===========================================================================
  // BLOQUEADOS: LISTAR E DESBLOQUEAR
  // ===========================================================================

  async listBlocked(churchId: string, requesterId: string) {
    await this.ensureAdmin(churchId, requesterId);

    return this.prisma.churchMember.findMany({
      where: { churchId, status: ChurchMemberStatus.BLOCKED },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        role: true,
        status: true,
        updatedAt: true,
        user: { select: { id: true, name: true, email: true, photoUrl: true } },
      },
    });
  }

  async unblockMember(
    churchId: string,
    targetUserId: string,
    requesterId: string,
  ) {
    const requester = await this.ensureAdmin(churchId, requesterId);

    const target = await this.prisma.churchMember.findUnique({
      where: { churchId_userId: { churchId, userId: targetUserId } },
      select: { role: true, status: true },
    });

    if (!target || target.status !== ChurchMemberStatus.BLOCKED) {
      throw new NotFoundException("Esta pessoa não está bloqueada nesta igreja.");
    }

    if (
      target.role === ChurchRole.OWNER &&
      requester.role !== ChurchRole.OWNER
    ) {
      throw new ForbiddenException(
        "Apenas outro OWNER pode desbloquear um OWNER.",
      );
    }

    return this.prisma.churchMember.update({
      where: { churchId_userId: { churchId, userId: targetUserId } },
      data: { status: ChurchMemberStatus.ACTIVE },
      select: { id: true, userId: true, role: true, status: true },
    });
  }

  // ===========================================================================
  // BUSCAR IGREJA POR ID
  // ===========================================================================

  async getChurchById(churchId: string) {
    try {
      const church = await this.prisma.church.findUnique({
        where: { id: churchId },
        select: {
          id: true,
          name: true,
          slug: true,
          logoUrl: true,
          city: true,
          state: true,
          isPublic: true,
          requiresApproval: true,
          acceptingMembers: true,
          cnpj: true,
          phone: true,
          email: true,
          site: true,
          about: true,
          serviceTimes: true,
          address: true,
          social: true,
          createdAt: true,
          updatedAt: true,

          // ✅ Inclui terminology na leitura pública da igreja
          terminology: true,

          _count: {
            select: {
              members: {
                where: { status: ChurchMemberStatus.ACTIVE },
              },
            },
          },
        },
      });

      if (!church) {
        throw new NotFoundException("Igreja não encontrada.");
      }

      const { _count, terminology, ...rest } = church as any;
      return {
        ...rest,
        membersCount: _count?.members ?? 0,
        // Retorna terminology sempre completo com defaults aplicados
        terminology: this.buildTerminologyResponse(terminology),
      };
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw error;
      }

      this.handlePrismaError(error, "Erro ao buscar igreja.");
    }
  }

  // ===========================================================================
  // ATUALIZAR PERFIL DA IGREJA
  // ===========================================================================

  async updateChurchProfile(
    userId: string,
    churchId: string,
    dto: UpdateChurchProfileDto,
  ) {
    try {
      await this.ensureAdmin(churchId, userId);

      console.log("🟦 [ChurchesService.updateChurchProfile] input =>", {
        userId,
        churchId,
        dto,
      });

      const data: Prisma.ChurchUpdateInput = {
        ...(dto?.name !== undefined
          ? { name: this.normalizeText(dto.name) ?? undefined }
          : {}),

        ...((dto as any)?.logoUrl !== undefined
          ? { logoUrl: this.normalizeOptionalString((dto as any).logoUrl) }
          : {}),

        ...((dto as any)?.city !== undefined
          ? { city: this.normalizeOptionalString((dto as any).city) }
          : {}),

        ...((dto as any)?.state !== undefined
          ? { state: this.normalizeOptionalString((dto as any).state) }
          : {}),

        ...((dto as any)?.cnpj !== undefined
          ? { cnpj: this.normalizeOptionalString((dto as any).cnpj) }
          : {}),

        ...((dto as any)?.phone !== undefined
          ? { phone: this.normalizeOptionalString((dto as any).phone) }
          : {}),

        ...((dto as any)?.email !== undefined
          ? { email: this.normalizeOptionalString((dto as any).email) }
          : {}),

        ...((dto as any)?.site !== undefined
          ? { site: this.normalizeOptionalString((dto as any).site) }
          : {}),

        ...((dto as any)?.about !== undefined
          ? { about: this.normalizeOptionalString((dto as any).about) }
          : {}),

        ...((dto as any)?.serviceTimes !== undefined
          ? {
            serviceTimes: this.normalizeOptionalString(
              (dto as any).serviceTimes,
            ),
          }
          : {}),

        ...((dto as any)?.isPublic !== undefined
          ? { isPublic: Boolean((dto as any).isPublic) }
          : {}),

        ...((dto as any)?.requiresApproval !== undefined
          ? { requiresApproval: Boolean((dto as any).requiresApproval) }
          : {}),

        ...((dto as any)?.acceptingMembers !== undefined
          ? { acceptingMembers: Boolean((dto as any).acceptingMembers) }
          : {}),

        ...((dto as any)?.address !== undefined
          ? { address: (dto as any).address }
          : {}),

        ...((dto as any)?.social !== undefined
          ? { social: (dto as any).social }
          : {}),
      };

      if (
        Object.prototype.hasOwnProperty.call(data, "name") &&
        !data.name
      ) {
        throw new BadRequestException("Nome da igreja é obrigatório.");
      }

      const church = await this.prisma.church.update({
        where: { id: churchId },
        data,
        select: {
          id: true,
          name: true,
          slug: true,
          logoUrl: true,
          city: true,
          state: true,
          isPublic: true,
          requiresApproval: true,
          acceptingMembers: true,
          cnpj: true,
          phone: true,
          email: true,
          site: true,
          about: true,
          serviceTimes: true,
          address: true,
          social: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      console.log("🟩 [ChurchesService.updateChurchProfile] updated =>", {
        id: church.id,
        name: church.name,
      });

      return church;
    } catch (error) {
      if (
        error instanceof BadRequestException ||
        error instanceof ForbiddenException ||
        error instanceof NotFoundException
      ) {
        throw error;
      }

      this.handlePrismaError(error, "Erro ao atualizar perfil da igreja.");
    }
  }

  // ===========================================================================
  // LISTAR USUÁRIOS DA IGREJA
  // GET /churches/:id/users?q=&take=&cursor=
  // ===========================================================================

  async listChurchUsers(params: {
    churchId: string;
    requesterUserId: string;
    q?: string;
    take: number;
    cursor?: string | null;
  }) {
    try {
      const { churchId, requesterUserId, q, cursor } = params;

      await this.ensureActiveMember(churchId, requesterUserId);

      const take = Math.min(Math.max(Number(params.take || 30), 1), 100);
      const term = String(q || "").trim();

      const where: Prisma.ChurchMemberWhereInput = {
        churchId,
        status: ChurchMemberStatus.ACTIVE,
        ...(term
          ? {
            user: {
              OR: [
                {
                  name: {
                    contains: term,
                    mode: Prisma.QueryMode.insensitive,
                  },
                },
                {
                  email: {
                    contains: term,
                    mode: Prisma.QueryMode.insensitive,
                  },
                },
              ],
            },
          }
          : {}),
      };

      const rows = await this.prisma.churchMember.findMany({
        where,
        take: take + 1,
        ...(cursor
          ? {
            cursor: { id: cursor },
            skip: 1,
          }
          : {}),
        orderBy: [
          {
            createdAt: "desc",
          },
          {
            id: "desc",
          },
        ],
        select: {
          id: true,
          role: true,
          status: true,
          createdAt: true,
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

      const hasNext = rows.length > take;
      const data = hasNext ? rows.slice(0, take) : rows;

      return {
        items: data.map((row) => ({
          id: row.user.id,
          name: row.user.name ?? "Sem nome",
          email: row.user.email ?? null,
          photoUrl: row.user.photoUrl ?? null,
          role: row.role,
          status: row.status,
          memberSince: row.createdAt,
        })),
        nextCursor: hasNext ? data[data.length - 1]?.id ?? null : null,
      };
    } catch (error) {
      if (
        error instanceof ForbiddenException ||
        error instanceof NotFoundException
      ) {
        throw error;
      }

      this.handlePrismaError(error, "Erro ao listar usuários da igreja.");
    }
  }

  // ===========================================================================
  // GET TERMINOLOGY
  // GET /churches/:id/terminology
  // Acessível por qualquer membro ativo (para que todo o app use os termos).
  // ===========================================================================

  async getTerminology(churchId: string, requesterId: string) {
    try {
      // Qualquer membro ativo pode ler
      await this.ensureActiveMember(churchId, requesterId);

      const church = await this.prisma.church.findUnique({
        where: { id: churchId },
        select: { terminology: true },
      });

      if (!church) {
        throw new NotFoundException("Igreja não encontrada.");
      }

      return this.buildTerminologyResponse(church.terminology);
    } catch (error) {
      if (
        error instanceof ForbiddenException ||
        error instanceof NotFoundException
      ) {
        throw error;
      }

      this.handlePrismaError(error, "Erro ao buscar terminologia.");
    }
  }

  // ===========================================================================
  // UPDATE TERMINOLOGY
  // PATCH /churches/:id/terminology
  // Somente OWNER/ADMIN podem alterar.
  // Faz merge: só atualiza as chaves enviadas, mantém o restante intacto.
  // ===========================================================================

  async updateTerminology(
    churchId: string,
    requesterId: string,
    dto: UpdateTerminologyDto,
  ) {
    try {
      // Somente OWNER/ADMIN
      await this.ensureAdmin(churchId, requesterId);

      console.log("🟦 [ChurchesService.updateTerminology] input =>", {
        churchId,
        requesterId,
        dto,
      });

      // Busca terminology atual para fazer merge
      const church = await this.prisma.church.findUnique({
        where: { id: churchId },
        select: { terminology: true },
      });

      if (!church) {
        throw new NotFoundException("Igreja não encontrada.");
      }

      const current =
        church.terminology && typeof church.terminology === "object"
          ? (church.terminology as Record<string, string>)
          : {};

      // Sanitiza e filtra apenas as chaves permitidas vindas do DTO
      const incoming: Record<string, string> = {};
      for (const key of Array.from(TERMINOLOGY_ALLOWED_KEYS)) {
        const value = (dto as any)[key];
        if (value === undefined) continue; // chave não enviada → mantém atual

        const sanitized = String(value ?? "").trim();

        // Valor vazio ou igual ao default → remove do JSON (economiza espaço)
        if (!sanitized || sanitized === TERMINOLOGY_DEFAULTS[key]) {
          delete current[key]; // remove para não poluir o JSON salvo
        } else {
          incoming[key] = sanitized;
        }
      }

      // Merge: atual + novos valores
      const merged = { ...current, ...incoming };

      const updated = await this.prisma.church.update({
        where: { id: churchId },
        data: { terminology: merged },
        select: { terminology: true },
      });

      console.log("🟩 [ChurchesService.updateTerminology] saved =>", merged);

      // Retorna sempre o objeto completo com defaults aplicados
      return this.buildTerminologyResponse(updated.terminology);
    } catch (error) {
      if (
        error instanceof BadRequestException ||
        error instanceof ForbiddenException ||
        error instanceof NotFoundException
      ) {
        throw error;
      }

      this.handlePrismaError(error, "Erro ao atualizar terminologia.");
    }
  }

  // ===========================================================================
  // GET GIVING (contribuição)
  // GET /churches/:id/giving
  // Qualquer membro ativo pode ler. Retorna também o "PIX copia e cola".
  // ===========================================================================

  async getGiving(churchId: string, requesterId: string) {
    try {
      await this.ensureActiveMember(churchId, requesterId);

      const church = await this.prisma.church.findUnique({
        where: { id: churchId },
        select: { name: true, city: true, giving: true },
      });

      if (!church) {
        throw new NotFoundException("Igreja não encontrada.");
      }

      return buildGivingResponse(church.giving, church.name, church.city);
    } catch (error) {
      if (
        error instanceof ForbiddenException ||
        error instanceof NotFoundException
      ) {
        throw error;
      }

      this.handlePrismaError(error, "Erro ao buscar dados de contribuição.");
    }
  }

  // ===========================================================================
  // UPDATE GIVING (contribuição)
  // PUT /churches/:id/giving
  // Somente OWNER/ADMIN. Substitui toda a configuração.
  // ===========================================================================

  private validatePixKey(key: string, type: PixKeyType) {
    const k = normalizePixKey(key, type);
    const ok =
      (type === "CPF" && /^\d{11}$/.test(k)) ||
      (type === "CNPJ" && /^\d{14}$/.test(k)) ||
      (type === "EMAIL" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(k)) ||
      (type === "PHONE" && /^\+\d{12,13}$/.test(k)) ||
      (type === "RANDOM" && k.length >= 32 && k.length <= 36);

    if (!ok) {
      throw new BadRequestException("Chave PIX inválida para o tipo selecionado.");
    }
  }

  async updateGiving(churchId: string, requesterId: string, dto: UpdateGivingDto) {
    try {
      await this.ensureAdmin(churchId, requesterId);

      const pixKey = dto?.pix?.key?.trim();
      const keyType = (dto?.pix?.keyType || "RANDOM") as PixKeyType;
      if (pixKey) this.validatePixKey(pixKey, keyType);

      // Normaliza (remove vazios, aplica limites) antes de salvar
      const normalized = buildGivingInfo({
        ...dto,
        pix: dto?.pix ? { ...dto.pix, keyType } : null,
      });

      if (normalized.enabled && !normalized.pix && !normalized.bank && !normalized.otherInfo) {
        throw new BadRequestException(
          "Informe ao menos uma forma de contribuição (PIX, dados bancários ou outras informações).",
        );
      }

      const updated = await this.prisma.church.update({
        where: { id: churchId },
        data: { giving: normalized as unknown as Prisma.InputJsonValue },
        select: { name: true, city: true, giving: true },
      });

      return buildGivingResponse(updated.giving, updated.name, updated.city);
    } catch (error) {
      if (
        error instanceof BadRequestException ||
        error instanceof ForbiddenException ||
        error instanceof NotFoundException
      ) {
        throw error;
      }

      this.handlePrismaError(error, "Erro ao salvar dados de contribuição.");
    }
  }
}
