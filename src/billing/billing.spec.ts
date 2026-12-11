import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { isAdFreeActive, isPlatformAdmin } from './ad-free';
import { BillingService } from './billing.service';
import { PlatformAdminGuard } from './platform-admin.guard';

describe('isAdFreeActive', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  it('sem plano mostra anúncios', () => {
    expect(isAdFreeActive(null, now)).toBe(false);
    expect(isAdFreeActive({ adFree: false }, now)).toBe(false);
  });
  it('plano sem data de fim vale sempre', () => {
    expect(isAdFreeActive({ adFree: true, adFreeUntil: null }, now)).toBe(true);
  });
  it('respeita a data de fim', () => {
    expect(isAdFreeActive({ adFree: true, adFreeUntil: '2027-01-01' }, now)).toBe(true);
    expect(isAdFreeActive({ adFree: true, adFreeUntil: '2026-12-01' }, now)).toBe(false);
  });
});

describe('PlatformAdminGuard', () => {
  const ctx = (firebase: any) =>
    ({ switchToHttp: () => ({ getRequest: () => ({ firebase }) }) }) as unknown as ExecutionContext;
  const guard = new PlatformAdminGuard();

  beforeEach(() => {
    process.env.PLATFORM_ADMIN_EMAILS = 'Dono@App.com, outro@app.com';
  });

  it('libera e-mail da lista (sem diferenciar maiúsculas)', () => {
    expect(guard.canActivate(ctx({ email: 'dono@app.com', email_verified: true }))).toBe(true);
  });
  it('bloqueia e-mail fora da lista', () => {
    expect(() => guard.canActivate(ctx({ email: 'pastor@igreja.com', email_verified: true }))).toThrow(
      ForbiddenException,
    );
  });
  it('bloqueia e-mail não verificado', () => {
    expect(isPlatformAdmin('dono@app.com', false)).toBe(false);
  });
  it('bloqueia quando a variável está vazia', () => {
    process.env.PLATFORM_ADMIN_EMAILS = '';
    expect(isPlatformAdmin('dono@app.com', true)).toBe(false);
  });
});

describe('BillingService', () => {
  const prisma: any = {
    church: {
      findUnique: jest.fn(),
      update: jest.fn(({ data }) => Promise.resolve({ id: 'c1', name: 'Igreja', ...data })),
    },
  };
  const service = new BillingService(prisma);

  beforeEach(() => jest.clearAllMocks());

  it('status: usuário sem igreja vê anúncios', async () => {
    await expect(service.getAdsStatus(null)).resolves.toMatchObject({ showAds: true });
  });

  it('status: igreja com plano ativo não vê anúncios', async () => {
    prisma.church.findUnique.mockResolvedValueOnce({ adFree: true, adFreeUntil: null });
    await expect(service.getAdsStatus('c1')).resolves.toMatchObject({ showAds: false, adFree: true });
  });

  it('liberação manual grava origem e prazo', async () => {
    prisma.church.findUnique.mockResolvedValueOnce({ id: 'c1' });
    const r = await service.setAdFree('c1', { adFree: true, until: '2027-12-31', note: 'Pix' });
    expect(prisma.church.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ adFree: true, adFreeSource: 'manual', adFreeNote: 'Pix' }),
      }),
    );
    expect(r.adFreeActive).toBe(true);
  });

  it('remover plano limpa prazo e origem', async () => {
    prisma.church.findUnique.mockResolvedValueOnce({ id: 'c1' });
    const r = await service.setAdFree('c1', { adFree: false });
    expect(prisma.church.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ adFree: false, adFreeUntil: null }) }),
    );
    expect(r.adFreeActive).toBe(false);
  });
});
