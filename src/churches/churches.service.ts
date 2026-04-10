import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { ChurchMemberStatus, ChurchRole } from "@prisma/client";

@Injectable()
export class ChurchesService {
  constructor(private prisma: PrismaService) { }

  // ===========================================================================
  // HELPERS
  // ===========================================================================

  private async ensureActiveMember(churchId: string, userId: string) {
    const membership = await this.prisma.churchMember.findUnique({
      where: { churchId_userId: { churchId, userId } },
      select: { id: true, role: true, status: true },
    });

    if (!membership || membership.status !== ChurchMemberStatus.ACTIVE) {
      throw new ForbiddenException("Você não tem acesso a esta igreja.");
    }

    return membership;
  }

  private async ensureAdmin(churchId: string, userId: string) {
    const me = await this.ensureActiveMember(churchId, userId);

    const allowed = new Set<ChurchRole>([ChurchRole.OWNER, ChurchRole.ADMIN]);
    if (!allowed.has(me.role)) {
      throw new ForbiddenException("Apenas OWNER/ADMIN pode realizar esta ação.");
    }

    return me;
  }

  private slugify(input: string) {
    return (input || "")
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");
  }

  // ===========================================================================
  // METHODS (já usados no seu controller)
  // ===========================================================================

  async create(dto: any, userId: string) {
    const name = (dto?.name || "").trim();
    if (!name) throw new ConflictException("Nome inválido.");

    const slugBase = this.slugify(dto?.slug || name) || "igreja";
    let slug = slugBase;

    // garante slug único
    let i = 1;
    // tenta algumas variações simples
    while (true) {
      const exists = await this.prisma.church.findUnique({ where: { slug } });
      if (!exists) break;
      i += 1;
      slug = `${slugBase}-${i}`;
      if (i > 50) throw new ConflictException("Não foi possível gerar um slug único.");
    }

    return this.prisma.$transaction(async (tx) => {
      const church = await tx.church.create({
        data: {
          name,
          slug,
          // se dto tiver campos extras, pode passar aqui também:
          // isPublic: dto?.isPublic ?? true,
          // requiresApproval: dto?.requiresApproval ?? false,
        },
      });

      await tx.churchMember.create({
        data: {
          churchId: church.id,
          userId,
          role: ChurchRole.OWNER,
          status: ChurchMemberStatus.ACTIVE,
        },
      });

      // seta activeChurchId
      await tx.user.update({
        where: { id: userId },
        data: { activeChurchId: church.id },
      });

      return church;
    });
  }

  async myChurches(userId: string) {
    const memberships = await this.prisma.churchMember.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      select: {
        role: true,
        status: true,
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
          },
        },
      },
    });

    return memberships.map((m) => ({
      ...m.church,
      myRole: m.role,
      myStatus: m.status,
    }));
  }

  async listPublic(q?: string) {
    const term = (q || "").trim();
    return this.prisma.church.findMany({
      where: {
        isPublic: true,
        ...(term
          ? {
            OR: [
              { name: { contains: term, mode: "insensitive" } },
              { city: { contains: term, mode: "insensitive" } },
              { state: { contains: term, mode: "insensitive" } },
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
      },
      take: 50,
    });
  }

  async join(churchId: string, userId: string) {
    const church = await this.prisma.church.findUnique({
      where: { id: churchId },
      select: { id: true, acceptingMembers: true, requiresApproval: true },
    });

    if (!church) throw new NotFoundException("Igreja não encontrada.");
    if (!church.acceptingMembers) throw new ForbiddenException("Esta igreja não está aceitando membros.");

    const status = church.requiresApproval ? ChurchMemberStatus.PENDING : ChurchMemberStatus.ACTIVE;

    const membership = await this.prisma.churchMember.upsert({
      where: { churchId_userId: { churchId, userId } },
      create: {
        churchId,
        userId,
        role: ChurchRole.MEMBER,
        status,
      },
      update: {
        // se estava BLOCKED, não deixa voltar sozinho:
        // (se quiser permitir, remova esse guard)
        // status: status,
        // aqui vou manter simples:
        status,
      },
    });

    // se entrou direto como ACTIVE, pode setar activeChurchId
    if (membership.status === ChurchMemberStatus.ACTIVE) {
      await this.prisma.user.update({
        where: { id: userId },
        data: { activeChurchId: churchId },
      });
    }

    return membership;
  }

  async listPending(churchId: string, requesterId: string) {
    await this.ensureAdmin(churchId, requesterId);

    const rows = await this.prisma.churchMember.findMany({
      where: { churchId, status: ChurchMemberStatus.PENDING },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        role: true,
        status: true,
        createdAt: true,
        user: { select: { id: true, name: true, email: true, photoUrl: true } },
      },
    });

    return rows.map((r) => ({
      id: r.id,
      createdAt: r.createdAt,
      role: r.role,
      status: r.status,
      user: r.user,
    }));
  }

  async approveMember(churchId: string, targetUserId: string, requesterId: string) {
    await this.ensureAdmin(churchId, requesterId);

    const updated = await this.prisma.churchMember.update({
      where: { churchId_userId: { churchId, userId: targetUserId } },
      data: { status: ChurchMemberStatus.ACTIVE },
      select: { id: true, churchId: true, userId: true, status: true },
    });

    // opcional: setar igreja ativa do aprovado
    await this.prisma.user.update({
      where: { id: targetUserId },
      data: { activeChurchId: churchId },
    });

    return updated;
  }

  async rejectMember(churchId: string, targetUserId: string, requesterId: string) {
    await this.ensureAdmin(churchId, requesterId);

    // rejeitar = remover solicitação
    await this.prisma.churchMember.delete({
      where: { churchId_userId: { churchId, userId: targetUserId } },
    });

    return { ok: true };
  }

  async blockMember(churchId: string, targetUserId: string, requesterId: string) {
    await this.ensureAdmin(churchId, requesterId);

    const updated = await this.prisma.churchMember.update({
      where: { churchId_userId: { churchId, userId: targetUserId } },
      data: { status: ChurchMemberStatus.BLOCKED },
      select: { id: true, churchId: true, userId: true, status: true },
    });

    return updated;
  }

  async getChurchById(churchId: string) {
    const church = await this.prisma.church.findUnique({
      where: { id: churchId },
    });

    if (!church) throw new NotFoundException("Igreja não encontrada.");
    return church;
  }

  async updateChurchProfile(userId: string, churchId: string, dto: any) {
    await this.ensureAdmin(churchId, userId);

    console.log("🟦 [ChurchesService] updateChurchProfile => input", {
      userId,
      churchId,
      dto,
    });

    const church = await this.prisma.church.update({
      where: { id: churchId },
      data: {
        ...dto,
        // opcional: normalizar vazios pra null
        logoUrl: dto?.logoUrl === "" ? null : dto?.logoUrl,
        cnpj: dto?.cnpj === "" ? null : dto?.cnpj,
        phone: dto?.phone === "" ? null : dto?.phone,
        email: dto?.email === "" ? null : dto?.email,
        site: dto?.site === "" ? null : dto?.site,
        about: dto?.about === "" ? null : dto?.about,
        serviceTimes: dto?.serviceTimes === "" ? null : dto?.serviceTimes,
      },
    });

    console.log("🟩 [ChurchesService] updateChurchProfile => updated", {
      id: church.id,
      name: church.name,
      logoUrl: church.logoUrl,
      city: church.city,
      state: church.state,
      acceptingMembers: church.acceptingMembers,
      address: church.address,
      social: church.social,
    });

    return church;
  }


  // ===========================================================================
  // ✅ NOVO: LISTAR USUÁRIOS (User) DA IGREJA
  // GET /churches/:id/users?q=&take=&cursor=
  // ===========================================================================

  async listChurchUsers(params: {
    churchId: string;
    requesterUserId: string;
    q?: string;
    take: number;
    cursor?: string | null;
  }) {
    const { churchId, requesterUserId, q, take, cursor } = params;

    // permite qualquer membro ativo (OWNER/ADMIN/LEADER/MEMBER) ver a lista
    await this.ensureActiveMember(churchId, requesterUserId);

    const term = (q || "").trim();

    const where: any = {
      churchId,
      status: ChurchMemberStatus.ACTIVE,
      ...(term
        ? {
          user: {
            OR: [
              { name: { contains: term, mode: "insensitive" } },
              { email: { contains: term, mode: "insensitive" } },
            ],
          },
        }
        : {}),
    };

    const rows = await this.prisma.churchMember.findMany({
      where,
      take: take + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        id: true, // <- cursor
        user: { select: { id: true, name: true, email: true, photoUrl: true } },
      },
    });

    const hasNext = rows.length > take;
    const data = hasNext ? rows.slice(0, take) : rows;

    return {
      items: data.map((r) => ({
        id: r.user.id,
        name: r.user.name ?? "Sem nome",
        email: r.user.email ?? null,
        photoUrl: r.user.photoUrl ?? null,
      })),
      nextCursor: hasNext ? data[data.length - 1].id : null,
    };
  }
}