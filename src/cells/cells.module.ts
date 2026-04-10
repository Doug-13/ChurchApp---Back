import { Module } from "@nestjs/common";
import { CellsController } from "./cells.controller";
import { CellsService } from "./cells.service";
import { PrismaService } from "../prisma/prisma.service";

@Module({
  controllers: [CellsController],
  providers: [CellsService, PrismaService],
  exports: [CellsService],
})
export class CellsModule {}