import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { UsersModule } from './users/users.module';
import { ChurchesModule } from './churches/churches.module';
import { MinistriesModule } from "./ministries/ministries.module";
import { EventsModule } from './events/events.module';
import { CellsModule } from './cells/cells.module';


@Module({
  imports: [UsersModule, ChurchesModule, MinistriesModule, EventsModule, CellsModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
