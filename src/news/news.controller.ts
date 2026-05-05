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
} from '@nestjs/common';
import { Request } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import { NewsService } from './news.service';
import { CreateNewsDto } from './dto/create-news.dto';
import { UpdateNewsDto } from './dto/update-news.dto';

type RequestWithUser = Request & {
  user?: {
    id?: string;
    sub?: string;
    userId?: string;
    firebaseUid?: string;
    email?: string;
    activeChurchId?: string;
    churchId?: string;
  };
};

@Controller('news')
@UseGuards(AuthGuard)   // ← guard aplicado em todos os endpoints
export class NewsController {
  constructor(private readonly newsService: NewsService) {}

  @Get()
  async findAll(
    @Req() req: RequestWithUser,
    @Query('churchId') churchId?: string,
    @Query('q') q?: string,
    @Query('type') type?: string,
    @Query('take') take?: string,
    @Query('skip') skip?: string,
  ) {
    return this.newsService.findAll({
      user: req.user,
      churchId,
      q,
      type,
      take,
      skip,
    });
  }

  @Get(':id')
  async findOne(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Query('churchId') churchId?: string,
  ) {
    return this.newsService.findOne({ id, user: req.user, churchId });
  }

  @Post()
  async create(@Req() req: RequestWithUser, @Body() dto: CreateNewsDto) {
    return this.newsService.create({ dto, user: req.user });
  }

  @Patch(':id')
  async update(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Body() dto: UpdateNewsDto,
    @Query('churchId') churchId?: string,
  ) {
    return this.newsService.update({ id, dto, user: req.user, churchId });
  }

  @Delete(':id')
  async remove(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Query('churchId') churchId?: string,
  ) {
    return this.newsService.remove({ id, user: req.user, churchId });
  }
}