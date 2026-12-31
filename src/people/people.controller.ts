import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import {
  CreatePersonDto,
  LinkPersonDto,
  UpdatePersonDto,
} from './dto/person.dto';
import { PeopleService } from './people.service';

// Pessoas da igreja sem conta no app. A listagem vem junto em GET /users/members,
// com hasAccount: false e o id usado aqui.
@Controller('churches/:churchId/people')
@UseGuards(AuthGuard)
export class PeopleController {
  constructor(private readonly people: PeopleService) {}

  @Post()
  create(
    @Req() req: any,
    @Param('churchId') churchId: string,
    @Body() dto: CreatePersonDto,
  ) {
    return this.people.create(req.user.id, churchId, dto);
  }

  @Get(':id')
  get(
    @Req() req: any,
    @Param('churchId') churchId: string,
    @Param('id') id: string,
  ) {
    return this.people.get(req.user.id, churchId, id);
  }

  @Patch(':id')
  update(
    @Req() req: any,
    @Param('churchId') churchId: string,
    @Param('id') id: string,
    @Body() dto: UpdatePersonDto,
  ) {
    return this.people.update(req.user.id, churchId, id, dto);
  }

  @Delete(':id')
  remove(
    @Req() req: any,
    @Param('churchId') churchId: string,
    @Param('id') id: string,
  ) {
    return this.people.remove(req.user.id, churchId, id);
  }

  // A pessoa criou conta depois: une o cadastro e o histórico à conta dela.
  @Post(':id/link')
  link(
    @Req() req: any,
    @Param('churchId') churchId: string,
    @Param('id') id: string,
    @Body() dto: LinkPersonDto,
  ) {
    return this.people.link(req.user.id, churchId, id, dto.userId);
  }
}
