import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';

import { AppController } from './app.controller';
import { AppService } from './app.service';

import { UsersModule } from './users/users.module';
import { PeopleModule } from './people/people.module';
import { ChurchesModule } from './churches/churches.module';
import { MinistriesModule } from './ministries/ministries.module';
import { EventsModule } from './events/events.module';
import { CellsModule } from './cells/cells.module';
import { NewsModule } from './news/news.module';

import { PrismaModule } from './prisma/prisma.module';

import { SchedulesService } from './schedules/schedules.service';
import { SchedulesController } from './schedules/schedules.controller';
import { SchedulesModule } from './schedules/schedules.module';

import { NotificationsService } from './notifications/notifications.service';
import { NotificationsController } from './notifications/notifications.controller';
import { NotificationsModule } from './notifications/notifications.module';

import { RepertoiresModule } from './repertoires/repertoires.module';
import { SongsModule } from './songs/songs.module';

import { FilesModule } from './files/files.module';
import { BillingModule } from './billing/billing.module';

@Module({
  imports: [
    // Limite de requisições por IP: 120 por minuto.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),

    UsersModule,
    PeopleModule,
    ChurchesModule,
    MinistriesModule,
    EventsModule,
    CellsModule,
    NewsModule,
    PrismaModule,
    SchedulesModule,
    NotificationsModule,
    RepertoiresModule,
    SongsModule,

    // Cloudflare R2
    FilesModule,

    // Plano sem anúncios
    BillingModule,
  ],

  controllers: [
    AppController,
    SchedulesController,
    NotificationsController,
  ],

  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    AppService,
    SchedulesService,
    NotificationsService,
  ],
})
export class AppModule {}