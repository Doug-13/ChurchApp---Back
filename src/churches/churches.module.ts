import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { ChurchesController } from "./churches.controller";
import { ChurchesService } from "./churches.service";
import { NotificationsModule } from "../notifications/notifications.module";

@Module({
  imports: [PrismaModule, NotificationsModule],
  controllers: [ChurchesController],
  providers: [ChurchesService],
})
export class ChurchesModule {}
