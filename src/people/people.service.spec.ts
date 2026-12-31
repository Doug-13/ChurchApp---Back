import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PeopleService } from './people.service';
import { canManagePeople, canViewPeople, isMinor } from './people.rules';

const day = (years: number) => {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years, d.getUTCMonth(), 1);
  return d.toISOString().slice(0, 10);
};
const at = (label: string) => new Date(`${label}T12:00:00.000Z`);

function build(role: string | null, person: any = null, history = 0) {
  const row = (data: any) =>
    Promise.resolve({ cellLinks: [], ...person, ...data });
  const prisma: any = {
    churchMember: { findFirst: jest.fn().mockResolvedValue(role && { role }) },
    member: {
      findFirst: jest
        .fn()
        .mockResolvedValue(person && { cellLinks: [], ...person }),
      create: jest.fn(({ data }) => row(data)),
      update: jest.fn(({ data }) => row(data)),
      delete: jest.fn(),
    },
    cell: { updateMany: jest.fn() },
    cellMember: { deleteMany: jest.fn() },
    cellMeetingPresence: { count: jest.fn().mockResolvedValue(history) },
    eventAssignment: { count: jest.fn().mockResolvedValue(0) },
    scheduleAssignment: { count: jest.fn().mockResolvedValue(0) },
  };
  prisma.$transaction = (fn: any) => fn(prisma);
  return { prisma, service: new PeopleService(prisma) };
}

describe('regras de pessoas sem conta', () => {
  it('só administrador para cima gerencia, salvo permissão ajustada', () => {
    expect(canManagePeople({ role: 'ADMIN' })).toBe(true);
    expect(canManagePeople({ role: 'LEADER' })).toBe(false);
    expect(
      canManagePeople({
        role: 'LEADER',
        extraPermissions: { canManageMembers: true },
      }),
    ).toBe(true);
    expect(
      canManagePeople({
        role: 'ADMIN',
        extraPermissions: { canManageMembers: false },
      }),
    ).toBe(false);
    expect(canManagePeople(null)).toBe(false);
  });

  it('membro comum não vê; líder vê', () => {
    expect(canViewPeople({ role: 'MEMBER' })).toBe(false);
    expect(canViewPeople({ role: 'LEADER' })).toBe(true);
  });

  it('a maioridade começa no dia do aniversário de 18 anos', () => {
    const born = at('2009-03-10');
    expect(isMinor(born, new Date('2027-03-09T23:00:00Z'))).toBe(true);
    expect(isMinor(born, new Date('2027-03-10T00:00:00Z'))).toBe(false);
    expect(isMinor(null)).toBe(false);
  });
});

describe('PeopleService', () => {
  it('membro comum não cadastra', async () => {
    const { prisma, service } = build('MEMBER');
    await expect(
      service.create('u', 'c', { fullName: 'Ana', consent: true }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.member.create).not.toHaveBeenCalled();
  });

  it('exige a confirmação de que a pessoa concordou', async () => {
    const { service } = build('ADMIN');
    await expect(
      service.create('u', 'c', { fullName: 'Ana' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('exige responsável para menor de 18 anos', async () => {
    const { prisma, service } = build('ADMIN');
    const child = { fullName: 'Bia', birthday: day(8), consent: true };
    await expect(service.create('u', 'c', child)).rejects.toThrow(
      'responsável',
    );
    await service.create('u', 'c', {
      ...child,
      guardianName: 'Rui',
      guardianPhone: '51999998888',
    });
    expect(prisma.member.create.mock.calls[0][0].data).toMatchObject({
      guardianName: 'Rui',
      registeredById: 'u',
      consentAt: expect.any(Date),
    });
  });

  it('não guarda responsável de adulto e recusa data inválida', async () => {
    const { prisma, service } = build('ADMIN');
    await service.create('u', 'c', {
      fullName: 'Ana',
      birthday: day(70),
      guardianName: 'X',
      consent: true,
    });
    expect(prisma.member.create.mock.calls[0][0].data.guardianName).toBeNull();
    await expect(
      service.create('u', 'c', {
        fullName: 'Ana',
        birthday: '2001-02-30',
        consent: true,
      }),
    ).rejects.toThrow('inválida');
  });

  it('não deixa contornar o responsável ao editar', async () => {
    const child = {
      id: 'p',
      birthday: at(day(8)),
      guardianName: 'Rui',
      guardianPhone: '51',
      consentAt: new Date(),
    };
    const { service } = build('ADMIN', child);
    await expect(
      service.update('u', 'c', 'p', { birthday: null }),
    ).rejects.toThrow('nascimento');
    await expect(
      service.update('u', 'c', 'p', { guardianName: null }),
    ).rejects.toThrow('responsável');
    await expect(
      service.update('u', 'c', 'p', { city: 'Canoas' }),
    ).resolves.toMatchObject({ city: 'Canoas' });
  });

  it('pede novo consentimento quando o cadastro passa a ser de menor', async () => {
    const { service } = build('ADMIN', {
      id: 'p',
      birthday: null,
      consentAt: new Date(),
    });
    const dto = { birthday: day(8), guardianName: 'Rui', guardianPhone: '51' };
    await expect(service.update('u', 'c', 'p', dto)).rejects.toThrow(
      'autorizou',
    );
    await expect(
      service.update('u', 'c', 'p', { ...dto, consent: true }),
    ).resolves.toMatchObject({ isMinor: true });
  });

  it('apaga sem histórico e anonimiza com histórico', async () => {
    const a = build('ADMIN', { id: 'p' });
    await a.service.remove('u', 'c', 'p');
    expect(a.prisma.member.delete).toHaveBeenCalled();

    const b = build('ADMIN', { id: 'p' }, 2);
    await b.service.remove('u', 'c', 'p');
    expect(b.prisma.member.delete).not.toHaveBeenCalled();
    expect(b.prisma.member.update.mock.calls[0][0].data).toMatchObject({
      fullName: 'Membro removido',
      status: 'INACTIVE',
      phone: null,
      guardianName: null,
      birthday: null,
    });
  });

  it('não une criança a uma conta', async () => {
    const { service } = build('ADMIN', { id: 'p', birthday: at(day(8)) });
    await expect(service.link('u', 'c', 'p', 'u2')).rejects.toThrow('18 anos');
  });
});
