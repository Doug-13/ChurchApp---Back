import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { CellsService } from "./cells.service";
import { CreateCellDto } from "./dto/create-cell.dto";
import { UpdateCellDto } from "./dto/update-cell.dto";
import { AddCellMemberDto } from "./dto/add-cell-member.dto";
import { AuthGuard } from "../auth/auth.guard";
import { CreateCellMeetingDto } from "./dto/create-cell-meeting.dto";

@Controller("cells")
@UseGuards(AuthGuard)
export class CellsController {
  constructor(private readonly cellsService: CellsService) {}

  // GET /cells?churchId=...&q=...
  @Get()
  async list(
    @Req() req: any,
    @Query("churchId") churchId: string,
    @Query("q") q?: string,
  ) {
    return this.cellsService.listCells(req.user.id, churchId, q);
  }

  // POST /cells
  @Post()
  async create(@Req() req: any, @Body() dto: CreateCellDto) {
    return this.cellsService.createCell(req.user.id, dto);
  }

  // GET /cells/:id
  @Get(":id")
  async getOne(@Req() req: any, @Param("id") cellId: string) {
    return this.cellsService.getCell(req.user.id, cellId);
  }

  // PATCH /cells/:id
  @Patch(":id")
  async update(
    @Req() req: any,
    @Param("id") cellId: string,
    @Body() dto: UpdateCellDto,
  ) {
    return this.cellsService.updateCell(req.user.id, cellId, dto);
  }

  // DELETE /cells/:id
  @Delete(":id")
  async remove(@Req() req: any, @Param("id") cellId: string) {
    return this.cellsService.deleteCell(req.user.id, cellId);
  }

  // GET /cells/:id/members
  @Get(":id/members")
  async listMembers(@Req() req: any, @Param("id") cellId: string) {
    return this.cellsService.listCellMembers(req.user.id, cellId);
  }

  // POST /cells/:id/members
  @Post(":id/members")
  async addMember(
    @Req() req: any,
    @Param("id") cellId: string,
    @Body() dto: AddCellMemberDto,
  ) {
    return this.cellsService.addMember(req.user.id, cellId, dto.memberId);
  }

  // DELETE /cells/:id/members/:memberId
  @Delete(":id/members/:memberId")
  async removeMember(
    @Req() req: any,
    @Param("id") cellId: string,
    @Param("memberId") memberId: string,
  ) {
    return this.cellsService.removeMember(req.user.id, cellId, memberId);
  }

  // POST /cells/:id/meetings
  @Post(":id/meetings")
  async saveMeeting(
    @Req() req: any,
    @Param("id") cellId: string,
    @Body() dto: CreateCellMeetingDto,
  ) {
    return this.cellsService.saveMeeting(req.user.id, cellId, dto);
  }

  // GET /cells/:id/meetings?date=YYYY-MM-DD
  @Get(":id/meetings")
  async listMeetings(
    @Req() req: any,
    @Param("id") cellId: string,
    @Query("date") date?: string,
  ) {
    return this.cellsService.listMeetings(req.user.id, cellId, date);
  }

  // GET /cells/:id/meetings/:meetingId
  @Get(":id/meetings/:meetingId")
  async getMeeting(
    @Req() req: any,
    @Param("id") cellId: string,
    @Param("meetingId") meetingId: string,
  ) {
    return this.cellsService.getMeeting(req.user.id, cellId, meetingId);
  }
}
