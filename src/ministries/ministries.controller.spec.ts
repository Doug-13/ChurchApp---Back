import { Test, TestingModule } from '@nestjs/testing';
import { AuthGuard } from '../auth/auth.guard';
import { MinistriesController } from './ministries.controller';
import { MinistriesService } from './ministries.service';

describe('MinistriesController', () => {
  let controller: MinistriesController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MinistriesController],
      providers: [{ provide: MinistriesService, useValue: {} }],
    })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<MinistriesController>(MinistriesController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
