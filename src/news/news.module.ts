import { Module } from '@nestjs/common';
import { NewsController } from './news.controller';
import { NewsService } from './news.service';
// import { PrismaService } from '../prisma/prisma.service';
import { PrismaModule } from '../prisma/prisma.module'; 
import { NotificationsModule } from '../notifications/notifications.module';


@Module({
    imports: [PrismaModule, NotificationsModule],
    controllers: [NewsController],
    providers: [NewsService],
    exports: [NewsService],
})
export class NewsModule { }