import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class SchedulesService {
  constructor(private readonly prisma: PrismaService) {}

  private async assertMember(churchId: string, userId: string) {
    const member = await this.prisma.churchMember.findFirst({
      where: { churchId, userId, status: "ACTIVE" },
      select: { id: true },
    });
    if (!member) throw new ForbiddenException("Você não é membro ativo desta igreja.");
    return member;
  }

  // ── GET /churches/:churchId/schedules/my ─────────────────────────────────────
  // Returns all schedules where the logged user has an assignment.

  async getMySchedules(churchId: string, userId: string) {
    if (!userId) throw new ForbiddenException("Usuário não autenticado.");
    await this.assertMember(churchId, userId);

    // Find the Member record linked to this User in this Church
    const member = await this.prisma.member.findFirst({
      where: { churchId, userId },
      select: { id: true },
    });

    // User has no Member record in this church yet
    if (!member) return [];

    const assignments = await this.prisma.scheduleAssignment.findMany({
      where: {
        memberId: member.id,
        schedule: { churchId },
      },
      include: {
        schedule: {
          select: {
            id: true,
            title: true,
            date: true,
            notes: true,
          },
        },
      },
      orderBy: {
        schedule: { date: "asc" },
      },
    });

    return assignments.map((a) => ({
      assignmentId: a.id,
      scheduleId: a.schedule.id,
      title: a.schedule.title,
      date: a.schedule.date,
      notes: a.schedule.notes ?? null,
      roleName: a.roleName,
    }));
  }

  // ── GET /churches/:churchId/schedules ─────────────────────────────────────────

  async list(churchId: string, userId: string) {
    if (!userId) throw new ForbiddenException("Usuário não autenticado.");
    await this.assertMember(churchId, userId);

    const schedules = await this.prisma.schedule.findMany({
      where: { churchId },
      orderBy: { date: "asc" },
      include: {
        assignments: {
          include: {
            member: { select: { id: true, fullName: true, photoUrl: true } },
          },
        },
      },
    });

    return schedules.map((s) => ({
      id: s.id,
      title: s.title,
      date: s.date,
      notes: s.notes ?? null,
      assignments: s.assignments.map((a) => ({
        id: a.id,
        roleName: a.roleName,
        member: a.member,
      })),
    }));
  }

  // ── GET /churches/:churchId/schedules/:id ─────────────────────────────────────

  async getOne(churchId: string, userId: string, scheduleId: string) {
    if (!userId) throw new ForbiddenException("Usuário não autenticado.");
    await this.assertMember(churchId, userId);

    const schedule = await this.prisma.schedule.findFirst({
      where: { id: scheduleId, churchId },
      include: {
        assignments: {
          include: {
            member: { select: { id: true, fullName: true, photoUrl: true } },
          },
        },
      },
    });

    if (!schedule) throw new NotFoundException("Escala não encontrada.");

    return {
      id: schedule.id,
      title: schedule.title,
      date: schedule.date,
      notes: schedule.notes ?? null,
      assignments: schedule.assignments.map((a) => ({
        id: a.id,
        roleName: a.roleName,
        member: a.member,
      })),
    };
  }
}