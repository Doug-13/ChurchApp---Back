jest.mock('../auth/firebase-admin', () => ({
  initFirebaseAdmin: jest.fn(),
  admin: { auth: () => ({ deleteUser: mockDeleteUser }) },
}));
const mockDeleteUser = jest.fn().mockResolvedValue(undefined);
const mockFiles = { deleteUserFiles: jest.fn().mockResolvedValue(0) };

import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service';
import { FilesService } from '../files/files.service';
import { UsersService } from './users.service';

function makePrisma(opts: {
  requesterRole: string;
  targetRole: string;
  ownerCount?: number;
}) {
  return {
    user: {
      findUnique: jest
        .fn()
        .mockResolvedValue({ activeChurchId: 'church-1', firebaseUid: 'fb' }),
    },
    member: { findFirst: jest.fn().mockResolvedValue(null) },
    churchMember: {
      findFirst: jest.fn(({ where }) =>
        Promise.resolve(
          where.userId === 'requester'
            ? { role: opts.requesterRole }
            : where.userId === 'target'
              ? { id: 'cm-target', role: opts.targetRole }
              : null,
        ),
      ),
      count: jest.fn().mockResolvedValue(opts.ownerCount ?? 1),
      update: jest.fn(({ data }) =>
        Promise.resolve({ role: data.role, extraPermissions: data.extraPermissions }),
      ),
    },
  };
}

async function build(prisma: any) {
  const module: TestingModule = await Test.createTestingModule({
    providers: [
      UsersService,
      { provide: PrismaService, useValue: prisma },
      { provide: FilesService, useValue: mockFiles },
    ],
  }).compile();
  return module.get(UsersService);
}

describe('UsersService.updateMemberPermissions', () => {
  it('MEMBER não pode alterar permissões', async () => {
    const prisma = makePrisma({ requesterRole: 'MEMBER', targetRole: 'MEMBER' });
    const service = await build(prisma);
    await expect(
      service.updateMemberPermissions('requester', 'target', { role: 'LEADER' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.churchMember.update).not.toHaveBeenCalled();
  });

  it('ADMIN não pode promover a OWNER', async () => {
    const prisma = makePrisma({ requesterRole: 'ADMIN', targetRole: 'MEMBER' });
    const service = await build(prisma);
    await expect(
      service.updateMemberPermissions('requester', 'target', { role: 'OWNER' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('ADMIN não pode rebaixar OWNER', async () => {
    const prisma = makePrisma({ requesterRole: 'ADMIN', targetRole: 'OWNER', ownerCount: 2 });
    const service = await build(prisma);
    await expect(
      service.updateMemberPermissions('requester', 'target', { role: 'MEMBER' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('não deixa a igreja sem responsável', async () => {
    const prisma = makePrisma({ requesterRole: 'OWNER', targetRole: 'OWNER', ownerCount: 1 });
    const service = await build(prisma);
    await expect(
      service.updateMemberPermissions('requester', 'target', { role: 'ADMIN' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.churchMember.update).not.toHaveBeenCalled();
  });

  it('OWNER rebaixa outro OWNER quando há mais de um', async () => {
    const prisma = makePrisma({ requesterRole: 'OWNER', targetRole: 'OWNER', ownerCount: 2 });
    const service = await build(prisma);
    await expect(
      service.updateMemberPermissions('requester', 'target', { role: 'ADMIN' }),
    ).resolves.toMatchObject({ success: true, role: 'ADMIN' });
  });

  it('ignora permissões extras desconhecidas', async () => {
    const prisma = makePrisma({ requesterRole: 'OWNER', targetRole: 'MEMBER' });
    const service = await build(prisma);
    await service.updateMemberPermissions('requester', 'target', {
      role: 'LEADER',
      extraPermissions: { hackTudo: true } as any,
    });
    expect(prisma.churchMember.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { role: 'LEADER', extraPermissions: null },
      }),
    );
  });
});

describe('UsersService.updateMember', () => {
  const profile = {
    id: 'target', activeChurchId: 'church-1', firebaseUid: 'fb',
    email: 'ana@x.com', name: 'Ana', phone: '519', street: null,
    number: null, neighborhood: null, city: null,
  };
  // O que o app envia: o formulário inteiro, mesmo mudando só o cargo.
  const form = { name: 'Ana', email: 'Ana@x.com', phone: '519', status: 'ACTIVE' };

  function prismaFor(requesterRole: string, targetRole: string) {
    const prisma: any = makePrisma({ requesterRole, targetRole, ownerCount: 2 });
    prisma.user.findUnique.mockResolvedValue(profile);
    prisma.user.update = jest.fn().mockResolvedValue({});
    const find = prisma.churchMember.findFirst;
    prisma.churchMember.findFirst = jest.fn(async (args: any) => {
      const row = await find(args);
      return row && { ...row, userId: args.where.userId };
    });
    return prisma;
  }

  it.each(['ADMIN', 'OWNER'])('OWNER promove um membro a %s', async (role) => {
    const prisma = prismaFor('OWNER', 'MEMBER');
    await (await build(prisma)).updateMember('requester', 'target', { ...form, role } as any);
    expect(prisma.churchMember.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'cm-target' }, data: { role, extraPermissions: null } }),
    );
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('sem mudar o cargo, grava só o que mudou e mantém as permissões', async () => {
    const prisma = prismaFor('ADMIN', 'LEADER');
    await (await build(prisma)).updateMember('requester', 'target', {
      ...form, role: 'LEADER', city: 'Canoas',
    } as any);
    expect(prisma.churchMember.update).not.toHaveBeenCalled();
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'target' }, data: { city: 'Canoas' },
    });
  });

  it.each([
    ['LEADER edita', 'LEADER', 'MEMBER', {}],
    ['MEMBER edita', 'MEMBER', 'MEMBER', {}],
    ['ADMIN promove a OWNER', 'ADMIN', 'MEMBER', { role: 'OWNER' }],
    ['ADMIN edita OWNER', 'ADMIN', 'OWNER', {}],
    ['troca de e-mail', 'OWNER', 'MEMBER', { email: 'outro@x.com' }],
    ['inativação', 'OWNER', 'MEMBER', { status: 'INACTIVE' }],
    ['observações', 'OWNER', 'MEMBER', { notes: 'texto' }],
  ])('recusa sem gravar nada: %s', async (_n, requester, target, extra) => {
    const prisma = prismaFor(requester, target);
    const service = await build(prisma);
    await expect(
      service.updateMember('requester', 'target', { ...form, name: 'Outro', ...extra } as any),
    ).rejects.toThrow();
    expect(prisma.churchMember.update).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
});

describe('UsersService.deleteAccount', () => {
  function prismaFor(opts: { ownerOf?: boolean; otherOwners?: number; otherMembers?: number }) {
    const op = () => ({ updateMany: jest.fn().mockReturnValue('op') });
    return {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'u1', firebaseUid: 'fb1' }),
        delete: jest.fn().mockReturnValue('op'),
      },
      churchMember: {
        findMany: jest.fn().mockResolvedValue(
          opts.ownerOf ? [{ churchId: 'c1', church: { name: 'Igreja' } }] : [],
        ),
        count: jest.fn(({ where }) =>
          Promise.resolve(where.role ? opts.otherOwners ?? 0 : opts.otherMembers ?? 0),
        ),
      },
      event: op(), newsPost: op(), schedule: op(), cellMeeting: op(),
      repertoire: op(), song: op(), member: op(),
      $transaction: jest.fn().mockResolvedValue([]),
    };
  }

  beforeEach(() => jest.clearAllMocks());

  it('exclui banco, arquivos e login do Firebase', async () => {
    const prisma = prismaFor({});
    const service = await build(prisma);
    await expect(service.deleteAccount('u1')).resolves.toEqual({ success: true });
    expect(prisma.$transaction).toHaveBeenCalled();
    expect(prisma.user.delete).toHaveBeenCalledWith({ where: { id: 'u1' } });
    expect(prisma.member.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ userId: null, phone: null }) }),
    );
    expect(mockFiles.deleteUserFiles).toHaveBeenCalledWith('u1');
    expect(mockDeleteUser).toHaveBeenCalledWith('fb1');
  });

  it('bloqueia único responsável de igreja com membros', async () => {
    const prisma = prismaFor({ ownerOf: true, otherOwners: 0, otherMembers: 3 });
    const service = await build(prisma);
    await expect(service.deleteAccount('u1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('permite se houver outro responsável', async () => {
    const prisma = prismaFor({ ownerOf: true, otherOwners: 1, otherMembers: 3 });
    const service = await build(prisma);
    await expect(service.deleteAccount('u1')).resolves.toEqual({ success: true });
  });

  it('conclui mesmo se a remoção de arquivos falhar', async () => {
    mockFiles.deleteUserFiles.mockRejectedValueOnce(new Error('r2 down'));
    const prisma = prismaFor({});
    const service = await build(prisma);
    jest.spyOn(console, 'error').mockImplementation(() => {});
    await expect(service.deleteAccount('u1')).resolves.toEqual({ success: true });
    expect(mockDeleteUser).toHaveBeenCalled();
  });
});

describe('UsersService — aceite dos termos', () => {
  const acceptedAt = new Date('2027-01-02');
  const prismaFor = (row: any) => ({
    user: { findUnique: jest.fn().mockResolvedValue({ id: 'u1', firebaseUid: 'fb1', activeChurchId: null }) },
    churchMember: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
    userConsent: {
      findUnique: jest.fn().mockResolvedValue(row),
      upsert: jest.fn().mockResolvedValue({ version: 'v1', acceptedAt }),
    },
  });
  afterEach(() => { delete process.env.TERMS_VERSION; });

  it('sem TERMS_VERSION usa a versão publicada', async () => {
    expect((await (await build(prismaFor(null))).getMe('u1')).consent).toEqual({ version: '2026-12-31', acceptedAt: null });
  });

  it('com TERMS_VERSION vazia não consulta nem pede aceite', async () => {
    process.env.TERMS_VERSION = '';
    const prisma = prismaFor(null);
    const me = await (await build(prisma)).getMe('u1');
    expect(me.consent).toBeNull();
    expect(prisma.userConsent.findUnique).not.toHaveBeenCalled();
  });

  it('informa se a versão atual já foi aceita', async () => {
    process.env.TERMS_VERSION = 'v1';
    expect((await (await build(prismaFor(null))).getMe('u1')).consent).toEqual({ version: 'v1', acceptedAt: null });
    expect((await (await build(prismaFor({ acceptedAt }))).getMe('u1')).consent).toEqual({ version: 'v1', acceptedAt });
  });

  it('grava o aceite só da versão atual', async () => {
    process.env.TERMS_VERSION = 'v1';
    const prisma = prismaFor(null);
    const service = await build(prisma);
    await expect(service.acceptTerms('u1', 'v0')).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.userConsent.upsert).not.toHaveBeenCalled();
    await expect(service.acceptTerms('u1', 'v1')).resolves.toEqual({ version: 'v1', acceptedAt });
  });
});
