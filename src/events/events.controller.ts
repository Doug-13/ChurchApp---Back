import {
  Body,
  Controller,
  Get,
  Logger,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { EventsService } from "./events.service";
import { AuthGuard } from "../auth/auth.guard";
import type { CreateEventDto } from "./dto/create-event.dto";
import type { UpdateEventDto } from "./dto/update-event.dto";

@Controller("churches/:churchId/events")
@UseGuards(AuthGuard)
export class EventsController {
  private readonly logger = new Logger(EventsController.name);

  constructor(private readonly events: EventsService) { }

  @Post()
  async create(@Param("churchId") churchId: string, @Body() dto: CreateEventDto, @Req() req: any) {
    const userId = req?.user?.id || req?.userId; // ajuste se seu AuthGuard usar outro campo
    this.logger.log(`POST /churches/${churchId}/events userId=${userId}`);

    // ✅ LOG DO QUE CHEGOU DO APP
    this.logger.debug(`EVENT CREATE DTO: ${JSON.stringify(dto)}`);

    return this.events.createEvent(churchId, userId, dto);
  }

  @Get(":id")
  async getOne(@Param("churchId") churchId: string, @Param("id") id: string, @Req() req: any) {
    const userId = req?.user?.id || req?.userId;
    this.logger.log(`GET /churches/${churchId}/events/${id} userId=${userId}`);
    return this.events.getEvent(churchId, userId, id);
  }

  @Get()
  async list(@Param("churchId") churchId: string, @Req() req: any) {
    const userId = req?.user?.id || req?.userId;
    this.logger.log(`GET /churches/${churchId}/events userId=${userId}`);
    return this.events.listEvents(churchId, userId);
  }

  @Patch(":id")
  async update(
    @Param("churchId") churchId: string,
    @Param("id") id: string,
    @Body() dto: UpdateEventDto,
    @Req() req: any
  ) {
    const userId = req?.user?.id || req?.userId;
    this.logger.log(`PATCH /churches/${churchId}/events/${id} userId=${userId}`);

    // ✅ LOG DO QUE CHEGOU DO APP
    this.logger.debug(`EVENT UPDATE DTO: ${JSON.stringify(dto)}`);

    return this.events.updateEvent(churchId, userId, id, dto);
  }
}