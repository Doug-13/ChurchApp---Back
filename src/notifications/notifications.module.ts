// src/notifications/notifications.module.ts

import { Module } from "@nestjs/common";
import { NotificationsController } from "./notifications.controller";
import { NotificationsService } from "./notifications.service";
import { PrismaModule } from "../prisma/prisma.module"; // ajuste o path se necessário

@Module({
  imports:     [PrismaModule],
  controllers: [NotificationsController],
  providers:   [NotificationsService],
  exports:     [NotificationsService], // exporta para outros modules usarem os helpers
})
export class NotificationsModule {}