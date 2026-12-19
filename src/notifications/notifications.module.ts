// src/notifications/notifications.module.ts

import { Module } from "@nestjs/common";

import { NotificationsController } from "./notifications.controller";
import { NotificationsJobsController } from "./notifications-jobs.controller";
import { NotificationsService } from "./notifications.service";
import { PrismaModule } from "../prisma/prisma.module";

@Module({
  imports: [
    PrismaModule,
  ],
  controllers: [
    NotificationsController,
    NotificationsJobsController,
  ],
  providers: [
    NotificationsService,
  ],
  exports: [
    NotificationsService,
  ],
})
export class NotificationsModule {}
