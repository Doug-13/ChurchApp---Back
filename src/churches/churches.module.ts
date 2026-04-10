import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { ChurchesController } from "./churches.controller";
import { ChurchesService } from "./churches.service";

@Module({
  imports: [PrismaModule],
  controllers: [ChurchesController],
  providers: [ChurchesService],
})
export class ChurchesModule {}
