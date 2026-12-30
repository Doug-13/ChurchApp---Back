import {
  Body,
  Controller,
  Delete,
  Get,
  Logger,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { EventsService } from "./events.service";
import { AuthGuard } from "../auth/auth.guard";
import type { CreateEventDto } from "./dto/create-event.dto";
import type { UpdateEventDto } from "./dto/update-event.dto";
import { UpsertEventStatisticsDto } from "./dto/upsert-event-statistics.dto";

@Controller("churches/:churchId/events")
@UseGuards(AuthGuard)
export class EventsController {
  private readonly logger = new Logger(EventsController.name);

  constructor(private readonly events: EventsService) {}

  // ── Events CRUD ───────────────────────────────────────────────────────────────

  @Post()
  async create(
    @Param("churchId") churchId: string,
    @Body() dto: CreateEventDto,
    @Req() req: any,
  ) {
    const userId = req?.user?.id;
    this.logger.log(`POST /churches/${churchId}/events userId=${userId}`);
    return this.events.createEvent(churchId, userId, dto);
  }

  @Patch(":eventId")
  async update(
    @Param("churchId") churchId: string,
    @Param("eventId") eventId: string,
    @Body() dto: UpdateEventDto,
    @Req() req: any,
  ) {
    const userId = req?.user?.id;
    this.logger.log(`PATCH /churches/${churchId}/events/${eventId} userId=${userId}`);
    return this.events.updateEvent(churchId, userId, eventId, dto);
  }

  // Exclui o evento com escala, estatísticas e visitantes. Só OWNER/ADMIN
  // (ou quem tiver a permissão extra canDeleteEvent).
  @Delete(":eventId")
  async remove(
    @Param("churchId") churchId: string,
    @Param("eventId") eventId: string,
    @Req() req: any,
  ) {
    const userId = req?.user?.id;
    this.logger.log(`DELETE /churches/${churchId}/events/${eventId} userId=${userId}`);
    return this.events.deleteEvent(churchId, userId, eventId);
  }

  // ── My assignments — MUST be before :eventId ──────────────────────────────────

  @Get("my-assignments")
  async myAssignments(@Param("churchId") churchId: string, @Req() req: any) {
    const userId = req?.user?.id;
    this.logger.log(`GET /churches/${churchId}/events/my-assignments userId=${userId}`);
    return this.events.getMyAssignments(churchId, userId);
  }

  // ── Estatísticas pós-evento — antes de :eventId ───────────────────────────

  @Get("statistics/dashboard")
  async statisticsDashboard(
    @Param("churchId") churchId: string,
    @Query("month") month: string | undefined,
    @Req() req: any,
  ) {
    return this.events.getStatisticsDashboard(
      churchId,
      req?.user?.id,
      month,
    );
  }

  @Get("statistics/summary")
  async statisticsSummary(
    @Param("churchId") churchId: string,
    @Req() req: any,
  ) {
    return this.events.getStatisticsSummary(churchId, req?.user?.id);
  }

  @Get(":eventId/statistics")
  async getStatistics(
    @Param("churchId") churchId: string,
    @Param("eventId") eventId: string,
    @Req() req: any,
  ) {
    return this.events.getEventStatistics(churchId, req?.user?.id, eventId);
  }

  @Patch(":eventId/statistics")
  async upsertStatistics(
    @Param("churchId") churchId: string,
    @Param("eventId") eventId: string,
    @Body() dto: UpsertEventStatisticsDto,
    @Req() req: any,
  ) {
    return this.events.upsertEventStatistics(churchId, req?.user?.id, eventId, dto);
  }

  // ── Confirm / decline ─────────────────────────────────────────────────────────

  @Patch(":eventId/assignments/confirm")
  async confirmAssignment(
    @Param("churchId") churchId: string,
    @Param("eventId") eventId: string,
    @Body() body: { status: "CONFIRMED" | "DECLINED"; notes?: string },
    @Req() req: any,
  ) {
    const userId = req?.user?.id;
    this.logger.log(`PATCH .../events/${eventId}/assignments/confirm userId=${userId}`);
    return this.events.confirmAssignment(churchId, userId, eventId, body);
  }

  // ── Get single / list ─────────────────────────────────────────────────────────

  @Get(":eventId")
  async getOne(
    @Param("churchId") churchId: string,
    @Param("eventId") eventId: string,
    @Req() req: any,
  ) {
    const userId = req?.user?.id;
    this.logger.log(`GET /churches/${churchId}/events/${eventId} userId=${userId}`);
    return this.events.getEvent(churchId, userId, eventId);
  }

  @Get()
  async list(@Param("churchId") churchId: string, @Req() req: any) {
    const userId = req?.user?.id;
    this.logger.log(`GET /churches/${churchId}/events userId=${userId}`);
    return this.events.listEvents(churchId, userId);
  }
}
