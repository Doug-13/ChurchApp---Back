import {
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';

import { FilesService } from './files.service';

/**
 * Link permanente para imagens enviadas pelo app.
 *
 * O bucket do R2 é privado e as URLs assinadas expiram em 1 hora.
 * Por isso o app salva no banco este link estável, e cada acesso
 * redireciona para uma URL assinada nova.
 *
 * Não exige login para que o componente <Image> consiga carregar.
 * A chave contém um UUID aleatório, então não dá para adivinhar.
 *
 * GET /files/view/users/{userId}/uploads/2026/12/foto-<uuid>.jpg
 */
@Controller('files/view')
export class FilesViewController {
  constructor(private readonly filesService: FilesService) {}

  @Get('*key')
  async view(
    @Param('key') keyParam: string | string[],
    @Res() res: Response,
  ) {
    const key = Array.isArray(keyParam) ? keyParam.join('/') : keyParam;

    if (!FilesService.isAppKey(key)) {
      throw new ForbiddenException('Chave de arquivo inválida');
    }

    const exists = await this.filesService.fileExists(key);
    if (!exists) {
      throw new NotFoundException('Arquivo não encontrado');
    }

    const url = await this.filesService.getSignedDownloadUrl(key, 60 * 60);

    res.setHeader('Cache-Control', 'private, max-age=3000');
    return res.redirect(302, url);
  }
}
