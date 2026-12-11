import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';

import { FilesController } from './files.controller';
import { FilesViewController } from './files-view.controller';
import { FilesService } from './files.service';

@Module({
  imports: [
    AuthModule,
    PrismaModule,
  ],

  controllers: [
    FilesViewController,
    FilesController,
  ],

  providers: [
    FilesService,
  ],

  exports: [
    FilesService,
  ],
})
export class FilesModule {}