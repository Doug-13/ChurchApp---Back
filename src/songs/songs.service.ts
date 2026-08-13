import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { ChurchMemberStatus, ChurchRole, Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { CreateSongDto } from "./dto/create-song.dto";
import { UpdateSongDto } from "./dto/update-song.dto";

@Injectable()
export class SongsService {
  constructor(private readonly prisma: PrismaService) {}

  private async membership(churchId: string, userId: string) {
    const member = await this.prisma.churchMember.findUnique({
      where: { churchId_userId: { churchId, userId } },
      select: { role: true, status: true, extraPermissions: true },
    });
    if (!member || member.status !== ChurchMemberStatus.ACTIVE)
      throw new ForbiddenException("Você não é membro ativo desta igreja.");
    return member;
  }

  private async assertManager(churchId: string, userId: string) {
    const member = await this.membership(churchId, userId);
    const extras = (member.extraPermissions || {}) as Record<string, boolean>;
    if (member.role !== ChurchRole.OWNER && extras.canManageSongCatalog !== true)
      throw new ForbiddenException("Sem permissão para gerenciar o catálogo de músicas.");
  }

  async list(churchId: string, userId: string, q = "") {
    await this.membership(churchId, userId);
    const term = q.trim();
    return this.prisma.song.findMany({
      where: { churchId, active: true, ...(term ? { OR: [
        { title: { contains: term, mode: "insensitive" } },
        { artist: { contains: term, mode: "insensitive" } },
      ] } : {}) },
      include: { _count: { select: { repertoireSongs: true } } },
      orderBy: [{ title: "asc" }, { artist: "asc" }],
    });
  }

  async getOne(churchId: string, userId: string, id: string) {
    await this.membership(churchId, userId);
    const song = await this.prisma.song.findFirst({ where: { id, churchId, active: true } });
    if (!song) throw new NotFoundException("Música não encontrada.");
    return song;
  }

  async create(churchId: string, userId: string, dto: CreateSongDto) {
    await this.assertManager(churchId, userId);
    return this.prisma.song.create({ data: {
      churchId, createdById: userId, title: dto.title.trim(),
      artist: dto.artist?.trim() || null, defaultTone: dto.defaultTone?.trim() || null,
      lyrics: dto.lyrics?.trim() || null, chordChart: dto.chordChart?.trim() || null,
      notes: dto.notes?.trim() || null, links: (dto.links || []).map(link => ({ label: link.label || null, url: link.url })) as Prisma.InputJsonValue,
    } });
  }

  async update(churchId: string, userId: string, id: string, dto: UpdateSongDto) {
    await this.assertManager(churchId, userId);
    await this.getOne(churchId, userId, id);
    return this.prisma.song.update({ where: { id }, data: {
      ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
      ...(dto.artist !== undefined ? { artist: dto.artist.trim() || null } : {}),
      ...(dto.defaultTone !== undefined ? { defaultTone: dto.defaultTone.trim() || null } : {}),
      ...(dto.lyrics !== undefined ? { lyrics: dto.lyrics.trim() || null } : {}),
      ...(dto.chordChart !== undefined ? { chordChart: dto.chordChart.trim() || null } : {}),
      ...(dto.notes !== undefined ? { notes: dto.notes.trim() || null } : {}),
      ...(dto.links !== undefined ? { links: dto.links.map(link => ({ label: link.label || null, url: link.url })) as Prisma.InputJsonValue } : {}),
    } });
  }

  async archive(churchId: string, userId: string, id: string) {
    await this.assertManager(churchId, userId);
    await this.getOne(churchId, userId, id);
    await this.prisma.song.update({ where: { id }, data: { active: false } });
    return { ok: true };
  }
}
