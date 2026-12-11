import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { FilesViewController } from './files-view.controller';
import { FilesService } from './files.service';

describe('FilesViewController (HTTP)', () => {
  let app: INestApplication;
  const filesService = {
    fileExists: jest.fn(),
    getSignedDownloadUrl: jest.fn().mockResolvedValue('https://r2.example/signed?sig=1'),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [FilesViewController],
      providers: [{ provide: FilesService, useValue: filesService }],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(() => app.close());
  beforeEach(() => jest.clearAllMocks());

  it('redireciona para uma URL assinada nova', async () => {
    filesService.fileExists.mockResolvedValue(true);
    const res = await request(app.getHttpServer()).get(
      '/files/view/users/u1/uploads/2026/12/foto-abc.jpg',
    );
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('https://r2.example/signed?sig=1');
    expect(filesService.getSignedDownloadUrl).toHaveBeenCalledWith(
      'users/u1/uploads/2026/12/foto-abc.jpg',
      3600,
    );
  });

  it('404 quando o arquivo não existe', async () => {
    filesService.fileExists.mockResolvedValue(false);
    const res = await request(app.getHttpServer()).get('/files/view/users/u1/uploads/x.jpg');
    expect(res.status).toBe(404);
  });

  it('403 para chaves fora do padrão do app', async () => {
    const res = await request(app.getHttpServer()).get('/files/view/backups/db.sql');
    expect(res.status).toBe(403);
    expect(filesService.fileExists).not.toHaveBeenCalled();
  });
});

describe('FilesService helpers', () => {
  it('monta link permanente com PUBLIC_API_URL', () => {
    const prev = process.env.PUBLIC_API_URL;
    process.env.PUBLIC_API_URL = 'https://api.example.com/';
    const url = FilesService.prototype.getPermanentUrl.call(
      {},
      'users/u1/uploads/2026/12/foto da igreja.jpg',
    );
    expect(url).toBe(
      'https://api.example.com/files/view/users/u1/uploads/2026/12/foto%20da%20igreja.jpg',
    );
    process.env.PUBLIC_API_URL = prev;
  });
});
