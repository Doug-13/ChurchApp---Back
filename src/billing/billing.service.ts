import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { isAdFreeActive } from './ad-free';
import { SetAdFreeDto } from './dto/set-ad-free.dto';

const AD_SELECT = {
  id: true,
  name: true,
  city: true,
  state: true,
  adFree: true,
  adFreeUntil: true,
  adFreeSource: true,
  adFreeNote: true,
} as const;

@Injectable()
export class BillingService {
  constructor(private readonly prisma: PrismaService) {}

  /** Status de anúncios para a igreja ativa do usuário. */
  async getAdsStatus(churchId: string | null | undefined) {
    if (!churchId) return { showAds: true, adFree: false, adFreeUntil: null };
    const church = await this.prisma.church.findUnique({
      where: { id: churchId },
      select: { adFree: true, adFreeUntil: true },
    });
    const active = isAdFreeActive(church);
    return {
      showAds: !active,
      adFree: active,
      adFreeUntil: active ? church?.adFreeUntil ?? null : null,
    };
  }

  /** Painel da plataforma: busca igrejas pelo nome. */
  async listChurches(q = '') {
    const rows = await this.prisma.church.findMany({
      where: q ? { name: { contains: q, mode: 'insensitive' } } : undefined,
      select: AD_SELECT,
      orderBy: { name: 'asc' },
      take: 50,
    });
    return rows.map((c) => ({ ...c, adFreeActive: isAdFreeActive(c) }));
  }

  /** Liberação manual (Pix/boleto) feita pela administração da plataforma. */
  async setAdFree(churchId: string, dto: SetAdFreeDto) {
    const exists = await this.prisma.church.findUnique({ where: { id: churchId }, select: { id: true } });
    if (!exists) throw new NotFoundException('Igreja não encontrada.');

    const c = await this.prisma.church.update({
      where: { id: churchId },
      data: dto.adFree
        ? {
            adFree: true,
            adFreeUntil: dto.until ? new Date(dto.until) : null,
            adFreeSource: 'manual',
            adFreeNote: dto.note ?? null,
          }
        : { adFree: false, adFreeUntil: null, adFreeSource: null, adFreeNote: dto.note ?? null },
      select: AD_SELECT,
    });
    return { ...c, adFreeActive: isAdFreeActive(c) };
  }
}
