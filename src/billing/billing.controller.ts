import { Body, Controller, Get, Param, Patch, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { BillingService } from './billing.service';
import { SetAdFreeDto } from './dto/set-ad-free.dto';
import { PlatformAdminGuard } from './platform-admin.guard';

@Controller()
@UseGuards(AuthGuard)
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  // ── GET /ads/status ─────────────────────────────────────────────────────────
  // O app consulta para decidir se mostra anúncios (igreja ativa do usuário).
  @Get('ads/status')
  status(@Req() req: any) {
    return this.billing.getAdsStatus(req.user?.activeChurchId);
  }

  // ── Painel da plataforma (só PLATFORM_ADMIN_EMAILS) ─────────────────────────
  @Get('platform/churches')
  @UseGuards(PlatformAdminGuard)
  list(@Query('q') q = '') {
    return this.billing.listChurches(q);
  }

  // PATCH /platform/churches/:id/ad-free  { adFree: true, until?: "2027-12-31", note?: "Pix" }
  @Patch('platform/churches/:id/ad-free')
  @UseGuards(PlatformAdminGuard)
  setAdFree(@Param('id') id: string, @Body() dto: SetAdFreeDto) {
    return this.billing.setAdFree(id, dto);
  }
}
