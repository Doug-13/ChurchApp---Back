jest.mock('../auth/firebase-admin', () => ({
  initFirebaseAdmin: jest.fn(),
  admin: { auth: () => ({ deleteUser: mockDeleteUser }) },
}));
const mockDeleteUser = jest.fn().mockResolvedValue(undefined);
const mockFiles = { deleteUserFiles: jest.fn().mockResolvedValue(0) };

import { ForbiddenException } from '@nestjs/common';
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
      church: { deleteMany: jest.fn().mockReturnValue('op') },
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

  it('apaga a igreja quando o dono é a única pessoa nela', async () => {
    const prisma = prismaFor({ ownerOf: true, otherOwners: 0, otherMembers: 0 });
    const service = await build(prisma);
    await expect(service.deleteAccount('u1')).resolves.toEqual({ success: true });
    expect(prisma.church.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['c1'] } } });
    expect(prisma.$transaction.mock.calls[0][0]).toHaveLength(9);
  });

  it('não apaga a igreja se houver outro responsável', async () => {
    const prisma = prismaFor({ ownerOf: true, otherOwners: 1, otherMembers: 3 });
    const service = await build(prisma);
    await service.deleteAccount('u1');
    expect(prisma.church.deleteMany).not.toHaveBeenCalled();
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
