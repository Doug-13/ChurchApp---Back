import { ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AuthGuard } from '../auth/auth.guard';
import { FilesController } from './files.controller';
import { FilesService } from './files.service';

describe('FilesController', () => {
  let controller: FilesController;
  const filesService = {
    deleteFile: jest.fn().mockResolvedValue(undefined),
    fileExists: jest.fn().mockResolvedValue(true),
    getSignedDownloadUrl: jest.fn().mockResolvedValue('https://signed'),
  };
  const req = { user: { id: 'user-a' } };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [FilesController],
      providers: [{ provide: FilesService, useValue: filesService }],
    })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get(FilesController);
  });

  describe('delete', () => {
    it('remove arquivo do próprio usuário', async () => {
      const key = encodeURIComponent('users/user-a/uploads/2026/12/foto.jpg');
      await expect(controller.delete(key, req)).resolves.toMatchObject({
        key: 'users/user-a/uploads/2026/12/foto.jpg',
      });
      expect(filesService.deleteFile).toHaveBeenCalled();
    });

    it('bloqueia arquivo de outro usuário', async () => {
      const key = encodeURIComponent('users/user-b/uploads/2026/12/foto.jpg');
      await expect(controller.delete(key, req)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(filesService.deleteFile).not.toHaveBeenCalled();
    });

    it('bloqueia prefixo parecido (user-a2)', async () => {
      const key = encodeURIComponent('users/user-a2/uploads/x.jpg');
      await expect(controller.delete(key, req)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('bloqueia quando não há usuário', async () => {
      const key = encodeURIComponent('users/user-a/uploads/x.jpg');
      await expect(controller.delete(key, {})).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });
  });

  describe('getFileUrl / exists', () => {
    it('aceita chave gerada pelo app', async () => {
      await expect(
        controller.getFileUrl('users/user-b/uploads/2026/12/x.jpg'),
      ).resolves.toMatchObject({ url: 'https://signed' });
    });

    it.each(['secrets/backup.sql', 'users/a/../../etc', 'users/a/other/x'])(
      'recusa chave fora do padrão: %s',
      async (key) => {
        await expect(controller.getFileUrl(key)).rejects.toBeInstanceOf(
          ForbiddenException,
        );
        await expect(controller.exists(key)).rejects.toBeInstanceOf(
          ForbiddenException,
        );
        expect(filesService.fileExists).not.toHaveBeenCalled();
      },
    );
  });
});
