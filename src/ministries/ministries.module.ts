import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { MinistriesController } from "./ministries.controller";
import { MinistriesService } from "./ministries.service";

@Module({
  imports: [PrismaModule],
  controllers: [MinistriesController],
  providers: [MinistriesService],
  // exports: [MinistriesService], // (opcional) só se outro módulo precisar usar o service
})
export class MinistriesModule {}