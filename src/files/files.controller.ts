import {
  BadRequestException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';

import { FileInterceptor } from '@nestjs/platform-express';

import { AuthGuard } from '../auth/auth.guard';

import { FilesService } from './files.service';

@Controller('files')
@UseGuards(AuthGuard)
export class FilesController {
  constructor(
    private readonly filesService: FilesService,
  ) {}

  /**
   * Upload tradicional.
   *
   * Mantemos este endpoint porque o front atual já utiliza:
   *
   * POST /files/upload
   */
  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        /**
         * Limite inicial:
         * 10 MB.
         */
        fileSize: 10 * 1024 * 1024,
      },
    }),
  )
  async upload(
    @UploadedFile()
    file: Express.Multer.File,

    @Req()
    req: any,
  ) {
    if (!file) {
      throw new BadRequestException(
        'Arquivo não enviado',
      );
    }

    const userId = req.user?.id;

    if (!userId) {
      throw new BadRequestException(
        'Usuário autenticado não encontrado',
      );
    }

    const uploaded = await this.filesService.uploadFile(
      file,
      String(userId),
    );

    /**
     * `url` passa a ser um link permanente (não expira).
     * `signedUrl` é a URL temporária de 1 hora, caso alguém precise.
     */
    const host = req.get?.('host');
    const fallback = host ? `${req.protocol}://${host}` : undefined;

    return {
      ...uploaded,
      signedUrl: uploaded.url,
      url: this.filesService.getPermanentUrl(uploaded.key, fallback),
    };
  }

  /**
   * Gera uma nova URL temporária para visualizar
   * um arquivo existente.
   *
   * Exemplo:
   *
   * GET /files/url?key=users/123/uploads/arquivo.jpg
   */
  @Get('url')
  async getFileUrl(
    @Query('key')
    key: string,
  ) {
    if (!key) {
      throw new BadRequestException(
        'Informe a chave do arquivo',
      );
    }

    this.assertAppKey(key);

    const exists =
      await this.filesService.fileExists(key);

    if (!exists) {
      throw new BadRequestException(
        'Arquivo não encontrado',
      );
    }

    const url =
      await this.filesService.getSignedDownloadUrl(
        key,
      );

    return {
      key,
      url,
    };
  }

  /**
   * Verifica se determinado arquivo existe.
   */
  @Get('exists')
  async exists(
    @Query('key')
    key: string,
  ) {
    if (!key) {
      throw new BadRequestException(
        'Informe a chave do arquivo',
      );
    }

    this.assertAppKey(key);

    const exists =
      await this.filesService.fileExists(key);

    return {
      key,
      exists,
    };
  }

  /**
   * Exclusão usando a chave codificada na URL.
   *
   * Exemplo:
   *
   * DELETE /files/users%2F123%2Fuploads%2Ffoto.jpg
   */
  @Delete(':key')
  async delete(
    @Param('key')
    encodedKey: string,

    @Req()
    req: any,
  ) {
    if (!encodedKey) {
      throw new BadRequestException(
        'Informe a chave do arquivo',
      );
    }

    const key = decodeURIComponent(encodedKey);

    /**
     * Cada usuário só pode remover arquivos que ele mesmo enviou.
     * As chaves são geradas como users/{userId}/uploads/...
     */
    const userId = req.user?.id;
    if (!userId || !key.startsWith(`users/${userId}/`)) {
      throw new ForbiddenException(
        'Você não tem permissão para remover este arquivo',
      );
    }

    await this.filesService.deleteFile(key);

    return {
      message: 'Arquivo removido com sucesso',
      key,
    };
  }

  /**
   * Só aceita chaves geradas pelo próprio upload do app
   * (users/{userId}/uploads/...), sem caminhos relativos.
   */
  private assertAppKey(key: string) {
    if (!FilesService.isAppKey(key)) {
      throw new ForbiddenException(
        'Chave de arquivo inválida',
      );
    }
  }
}
