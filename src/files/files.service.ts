import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';

import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  ListObjectsV2Command,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

import { randomUUID } from 'crypto';
import { extname } from 'path';

@Injectable()
export class FilesService {
  /**
   * Chaves geradas pelo upload do app: users/{userId}/uploads/...
   */
  static isAppKey(key: string): boolean {
    return (
      typeof key === 'string' &&
      /^users\/[^/]+\/uploads\/[^?#]+$/.test(key) &&
      !key.includes('..')
    );
  }

  /**
   * Link permanente servido por GET /files/view/{key}.
   * PUBLIC_API_URL deve apontar para o backend (ex.: https://churchapp-back.onrender.com).
   */
  getPermanentUrl(key: string, fallbackBaseUrl?: string): string {
    const base = (process.env.PUBLIC_API_URL || fallbackBaseUrl || '').replace(/\/+$/, '');
    const path = key.split('/').map(encodeURIComponent).join('/');
    return `${base}/files/view/${path}`;
  }

  private readonly r2: S3Client;
  private readonly bucketName: string;

  constructor() {
    const accountId = process.env.R2_ACCOUNT_ID;
    const accessKeyId = process.env.R2_ACCESS_KEY_ID;
    const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
    const bucketName = process.env.R2_BUCKET_NAME;

    if (!accountId) {
      throw new Error('R2_ACCOUNT_ID não configurado');
    }

    if (!accessKeyId) {
      throw new Error('R2_ACCESS_KEY_ID não configurado');
    }

    if (!secretAccessKey) {
      throw new Error('R2_SECRET_ACCESS_KEY não configurado');
    }

    if (!bucketName) {
      throw new Error('R2_BUCKET_NAME não configurado');
    }

    this.bucketName = bucketName;

    this.r2 = new S3Client({
      region: 'auto',

      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,

      credentials: {
        accessKeyId,
        secretAccessKey,
      },
    });
  }

  /**
   * Remove caracteres que podem causar problemas no nome do arquivo.
   */
  private sanitizeFileName(fileName: string): string {
    return fileName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9._-]/g, '-')
      .replace(/-+/g, '-')
      .toLowerCase();
  }

  /**
   * Valida os tipos de arquivo aceitos inicialmente pelo ChurchApp.
   *
   * Podemos ampliar posteriormente para PDF, áudio de repertório etc.
   */
  private validateMimeType(mimeType: string): void {
    const allowedTypes = [
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
    ];

    if (!allowedTypes.includes(mimeType)) {
      throw new BadRequestException(
        `Tipo de arquivo não permitido: ${mimeType}`,
      );
    }
  }

  /**
   * Gera uma extensão adequada.
   *
   * Primeiro tenta usar o nome original.
   * Caso não exista extensão, usa o MIME type.
   */
  private resolveExtension(
    originalName: string,
    mimeType: string,
  ): string {
    const originalExtension = extname(originalName).toLowerCase();

    if (originalExtension) {
      return originalExtension;
    }

    switch (mimeType) {
      case 'image/jpeg':
      case 'image/jpg':
        return '.jpg';

      case 'image/png':
        return '.png';

      case 'image/webp':
        return '.webp';

      default:
        return '';
    }
  }

  /**
   * Gera a chave do objeto dentro do bucket R2.
   *
   * Estrutura inicial:
   *
   * users/{userId}/uploads/{ano}/{mes}/{uuid}.ext
   */
  private generateObjectKey(
    userId: string,
    originalName: string,
    mimeType: string,
  ): string {
    const now = new Date();

    const year = now.getUTCFullYear();

    const month = String(now.getUTCMonth() + 1).padStart(2, '0');

    const extension = this.resolveExtension(
      originalName,
      mimeType,
    );

    const sanitizedOriginalName =
      this.sanitizeFileName(originalName);

    const baseName = sanitizedOriginalName
      .replace(/\.[^/.]+$/, '')
      .slice(0, 50);

    const uuid = randomUUID();

    return [
      'users',
      userId,
      'uploads',
      String(year),
      month,
      `${baseName}-${uuid}${extension}`,
    ].join('/');
  }

  /**
   * Envia arquivo ao Cloudflare R2.
   */
  async uploadFile(
    file: Express.Multer.File,
    userId: string,
  ): Promise<{
    path: string;
    url: string;
    key: string;
    contentType: string;
    size: number;
  }> {
    if (!file) {
      throw new BadRequestException(
        'Nenhum arquivo enviado',
      );
    }

    if (!userId) {
      throw new BadRequestException(
        'Usuário não identificado',
      );
    }

    this.validateMimeType(file.mimetype);

    const key = this.generateObjectKey(
      userId,
      file.originalname,
      file.mimetype,
    );

    try {
      await this.r2.send(
        new PutObjectCommand({
          Bucket: this.bucketName,
          Key: key,
          Body: file.buffer,
          ContentType: file.mimetype,

          Metadata: {
            originalName: encodeURIComponent(
              file.originalname,
            ),
            uploadedBy: userId,
          },
        }),
      );

      /**
       * O bucket está privado.
       *
       * Portanto criamos uma URL temporária para visualização.
       * Não devemos tratar essa URL como identificador permanente.
       */
      const url = await this.getSignedDownloadUrl(
        key,
        60 * 60,
      );

      return {
        path: key,
        key,
        url,
        contentType: file.mimetype,
        size: file.size,
      };
    } catch (error) {
      console.error(
        'Erro ao enviar arquivo para o Cloudflare R2:',
        error,
      );

      throw new InternalServerErrorException(
        'Não foi possível enviar o arquivo',
      );
    }
  }

  /**
   * Retorna URL temporária para leitura de um objeto privado.
   *
   * expiresIn:
   * 3600 segundos = 1 hora.
   */
  async getSignedDownloadUrl(
    key: string,
    expiresIn = 3600,
  ): Promise<string> {
    if (!key) {
      throw new BadRequestException(
        'Chave do arquivo não informada',
      );
    }

    const command = new GetObjectCommand({
      Bucket: this.bucketName,
      Key: key,
    });

    return getSignedUrl(
      this.r2,
      command,
      {
        expiresIn,
      },
    );
  }

  /**
   * Verifica se um objeto existe no R2.
   */
  async fileExists(key: string): Promise<boolean> {
    if (!key) {
      return false;
    }

    try {
      await this.r2.send(
        new HeadObjectCommand({
          Bucket: this.bucketName,
          Key: key,
        }),
      );

      return true;
    } catch {
      return false;
    }
  }

  /**
   * Remove um objeto do R2.
   */
  async deleteFile(key: string): Promise<void> {
    if (!key) {
      throw new BadRequestException(
        'Chave do arquivo não informada',
      );
    }

    try {
      await this.r2.send(
        new DeleteObjectCommand({
          Bucket: this.bucketName,
          Key: key,
        }),
      );
    } catch (error) {
      console.error(
        'Erro ao remover arquivo do Cloudflare R2:',
        error,
      );

      throw new InternalServerErrorException(
        'Não foi possível remover o arquivo',
      );
    }
  }

  /**
   * Remove todos os arquivos enviados por um usuário
   * (prefixo users/{userId}/). Usado na exclusão de conta.
   * Retorna quantos objetos foram removidos.
   */
  async deleteUserFiles(userId: string): Promise<number> {
    if (!userId) return 0;

    const prefix = `users/${userId}/`;
    let token: string | undefined;
    let removed = 0;

    do {
      const page = await this.r2.send(
        new ListObjectsV2Command({
          Bucket: this.bucketName,
          Prefix: prefix,
          ContinuationToken: token,
        }),
      );

      const objects = (page.Contents ?? [])
        .map((o) => o.Key)
        .filter((k): k is string => !!k)
        .map((Key) => ({ Key }));

      if (objects.length) {
        await this.r2.send(
          new DeleteObjectsCommand({
            Bucket: this.bucketName,
            Delete: { Objects: objects, Quiet: true },
          }),
        );
        removed += objects.length;
      }

      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);

    return removed;
  }
}
