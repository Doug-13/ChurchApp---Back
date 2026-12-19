// src/notifications/notifications-jobs.controller.ts
//
// Rotinas disparadas por um agendador externo (ex.: Render Cron Job ou
// cron-job.org), já que o servidor pode estar dormindo no horário.
// Proteção: header "x-cron-secret" igual à variável de ambiente CRON_SECRET.
// Sem CRON_SECRET configurado, a rota fica desligada.

import {
  Controller,
  Headers,
  HttpCode,
  Post,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { timingSafeEqual } from "crypto";
import { NotificationsService } from "./notifications.service";

function safeEqual(a: string, b: string) {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

@Controller("notifications/jobs")
export class NotificationsJobsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Post("cell-reminders")
  @HttpCode(200)
  async cellReminders(@Headers("x-cron-secret") secret?: string) {
    const expected = process.env.CRON_SECRET || "";
    if (!expected) {
      throw new ServiceUnavailableException("CRON_SECRET não configurado.");
    }
    if (!secret || !safeEqual(secret, expected)) {
      throw new UnauthorizedException("Segredo inválido.");
    }
    return this.notificationsService.sendCellMeetingReminders();
  }
}
