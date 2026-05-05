import {
  Controller,
  Get,
  Logger,
  Param,
  Req,
  UseGuards,
} from "@nestjs/common";
import { SchedulesService } from "./schedules.service";
import { AuthGuard } from "../auth/auth.guard";

@Controller("churches/:churchId/schedules")
@UseGuards(AuthGuard)
export class SchedulesController {
  private readonly logger = new Logger(SchedulesController.name);

  constructor(private readonly schedulesService: SchedulesService) {}

  // ✅ MUST be before @Get(':id') to avoid 'my' being treated as an id
  @Get("my")
  async mySchedules(@Param("churchId") churchId: string, @Req() req: any) {
    const userId = req?.user?.id;
    this.logger.log(`GET /churches/${churchId}/schedules/my userId=${userId}`);
    return this.schedulesService.getMySchedules(churchId, userId);
  }

  @Get(":id")
  async getOne(
    @Param("churchId") churchId: string,
    @Param("id") id: string,
    @Req() req: any,
  ) {
    const userId = req?.user?.id;
    this.logger.log(`GET /churches/${churchId}/schedules/${id} userId=${userId}`);
    return this.schedulesService.getOne(churchId, userId, id);
  }

  @Get()
  async list(@Param("churchId") churchId: string, @Req() req: any) {
    const userId = req?.user?.id;
    this.logger.log(`GET /churches/${churchId}/schedules userId=${userId}`);
    return this.schedulesService.list(churchId, userId);
  }
}