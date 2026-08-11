import { Module } from "@nestjs/common";
import { RepertoiresController } from "./repertoires.controller";
import { RepertoiresService } from "./repertoires.service";
import { PrismaModule } from "../prisma/prisma.module";

@Module({
  imports: [PrismaModule],
  controllers: [RepertoiresController],
  providers: [RepertoiresService],
  exports: [RepertoiresService],
})
export class RepertoiresModule {}