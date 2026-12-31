import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePersonDto, UpdatePersonDto } from './dto/person.dto';
import { canManagePeople, canViewPeople, isMinor } from './people.rules';

const PERSON_SELECT = {
  id: true,
  churchId: true,
  fullName: true,
  phone: true,
  email: true,
  birthday: true,
  street: true,
  number: true,
  neighborhood: true,
  city: true,
  guardianName: true,
  guardianPhone: true,
  consentAt: true,
  createdAt: true,
  cellLinks: { select: { cell: { select: { id: true, name: true } } } },
} satisfies Prisma.MemberSelect;

type Person = Prisma.MemberGetPayload<{ select: typeof PERSON_SELECT }>;

// Dados pessoais que só existem no cadastro sem conta.
const NO_PERSONAL_DATA = {
  phone: null,
  photoUrl: null,
  email: null,
  birthday: null,
  street: null,
  number: null,
  neighborhood: null,
  city: null,
  guardianName: null,
  guardianPhone: null,
};

const FIELDS = [
  'phone',
  'email',
  'street',
  'number',
  'neighborhood',
  'city',
  'guardianName',
  'guardianPhone',
] as const;

@Injectable()
export class PeopleService {
  constructor(private readonly prisma: PrismaService) {}

  async create(requesterId: string, churchId: string, dto: CreatePersonDto) {
    await this.requireManage(requesterId, churchId);
    const birthday = this.parseBirthday(dto.birthday);
    const minor = isMinor(birthday);

    this.checkGuardian(minor, dto.guardianName, dto.guardianPhone);
    this.checkConsent(minor, dto.consent);

    const person = await this.prisma.member.create({
      data: {
        churchId,
        fullName: dto.fullName,
        birthday,
        ...this.pick(dto),
        ...(minor ? {} : { guardianName: null, guardianPhone: null }),
        consentAt: new Date(),
        registeredById: requesterId,
      },
      select: PERSON_SELECT,
    });
    return this.toClient(person);
  }

  async get(requesterId: string, churchId: string, id: string) {
    if (!canViewPeople(await this.membership(requesterId, churchId))) {
      throw new ForbiddenException('Permissão insuficiente.');
    }
    return this.toClient(await this.find(churchId, id));
  }

  async update(
    requesterId: string,
    churchId: string,
    id: string,
    dto: UpdatePersonDto,
  ) {
    await this.requireManage(requesterId, churchId);
    const current = await this.find(churchId, id);

    if (dto.fullName === null) throw new BadRequestException('Informe o nome.');
    const birthday =
      dto.birthday === undefined
        ? current.birthday
        : this.parseBirthday(dto.birthday);
    const minor = isMinor(birthday);
    // Sem isto, apagar a data de uma criança dispensaria o responsável.
    if (!birthday && isMinor(current.birthday)) {
      throw new BadRequestException(
        'Informe a data de nascimento de quem tem menos de 18 anos.',
      );
    }

    this.checkGuardian(
      minor,
      dto.guardianName === undefined ? current.guardianName : dto.guardianName,
      dto.guardianPhone === undefined
        ? current.guardianPhone
        : dto.guardianPhone,
    );
    // O consentimento dado para um adulto não vale para uma criança.
    const needsConsent =
      !current.consentAt || (minor && !isMinor(current.birthday));
    if (needsConsent) this.checkConsent(minor, dto.consent);

    const person = await this.prisma.member.update({
      where: { id },
      data: {
        fullName: dto.fullName,
        birthday,
        ...this.pick(dto),
        ...(minor ? {} : { guardianName: null, guardianPhone: null }),
        ...(needsConsent
          ? { consentAt: new Date(), registeredById: requesterId }
          : {}),
      },
      select: PERSON_SELECT,
    });
    return this.toClient(person);
  }

  // Apaga os dados pessoais. Com histórico, mantém a linha anônima, como na
  // exclusão de conta, para os totais de presença não mudarem.
  async remove(requesterId: string, churchId: string, id: string) {
    await this.requireManage(requesterId, churchId);
    await this.find(churchId, id);

    await this.prisma.$transaction(async (tx) => {
      const [presences, events, schedules] = await Promise.all([
        tx.cellMeetingPresence.count({ where: { memberId: id } }),
        tx.eventAssignment.count({ where: { memberId: id } }),
        tx.scheduleAssignment.count({ where: { memberId: id } }),
      ]);
      if (presences + events + schedules === 0) {
        await tx.member.delete({ where: { id } });
        return;
      }
      await tx.cell.updateMany({
        where: { leaderId: id },
        data: { leaderId: null },
      });
      await tx.cell.updateMany({
        where: { viceLeaderId: id },
        data: { viceLeaderId: null },
      });
      await tx.cellMember.deleteMany({ where: { memberId: id } });
      await tx.member.update({
        where: { id },
        data: {
          ...NO_PERSONAL_DATA,
          fullName: 'Membro removido',
          status: 'INACTIVE',
          consentAt: null,
          registeredById: null,
        },
      });
    });
    return { success: true };
  }

  async link(
    requesterId: string,
    churchId: string,
    id: string,
    userId: string,
  ) {
    await this.requireManage(requesterId, churchId);
    const person = await this.find(churchId, id);
    if (isMinor(person.birthday)) {
      throw new BadRequestException(
        'A conta no app é para maiores de 18 anos. Confira a data de nascimento.',
      );
    }
    if (!(await this.membership(userId, churchId))) {
      throw new BadRequestException('Esta conta não participa da igreja.');
    }

    await this.prisma.$transaction(async (tx) => {
      const target = await tx.member.findFirst({
        where: { churchId, userId },
        select: { id: true },
      });
      if (!target) {
        // A partir daqui valem os dados do perfil da própria pessoa.
        await tx.member.update({
          where: { id },
          data: { ...NO_PERSONAL_DATA, userId },
        });
        return;
      }
      await this.moveHistory(tx, id, target.id);
      await tx.member.delete({ where: { id } });
    });
    return { success: true };
  }

  // ── Auxiliares ─────────────────────────────────────────────────────────────

  private async moveHistory(
    tx: Prisma.TransactionClient,
    from: string,
    to: string,
  ) {
    const move = { where: { memberId: from }, data: { memberId: to } };

    // Onde os dois cadastros já aparecem, fica o da conta.
    const cells = await tx.cellMember.findMany({
      where: { memberId: to },
      select: { cellId: true },
    });
    await tx.cellMember.deleteMany({
      where: { memberId: from, cellId: { in: cells.map((c) => c.cellId) } },
    });
    await tx.cellMember.updateMany(move);

    const attended = await tx.cellMeetingPresence.findMany({
      where: { memberId: from, present: true },
      select: { meetingId: true },
    });
    await tx.cellMeetingPresence.updateMany({
      where: {
        memberId: to,
        meetingId: { in: attended.map((p) => p.meetingId) },
      },
      data: { present: true },
    });
    const meetings = await tx.cellMeetingPresence.findMany({
      where: { memberId: to },
      select: { meetingId: true },
    });
    await tx.cellMeetingPresence.deleteMany({
      where: {
        memberId: from,
        meetingId: { in: meetings.map((p) => p.meetingId) },
      },
    });
    await tx.cellMeetingPresence.updateMany(move);

    const events = await tx.eventAssignment.findMany({
      where: { memberId: to },
      select: { eventId: true },
    });
    await tx.eventAssignment.deleteMany({
      where: { memberId: from, eventId: { in: events.map((e) => e.eventId) } },
    });
    await tx.eventAssignment.updateMany(move);
    await tx.scheduleAssignment.updateMany(move);
    await tx.repertoireSong.updateMany({
      where: { leadMemberId: from },
      data: { leadMemberId: to },
    });

    // Líder e vice não podem ser a mesma pessoa: a liderança prevalece.
    await tx.cell.updateMany({
      where: { leaderId: from },
      data: { leaderId: to },
    });
    await tx.cell.updateMany({
      where: { viceLeaderId: from },
      data: { viceLeaderId: to },
    });
    await tx.cell.updateMany({
      where: { leaderId: to, viceLeaderId: to },
      data: { viceLeaderId: null },
    });
  }

  private membership(userId: string, churchId: string) {
    return this.prisma.churchMember.findFirst({
      where: { churchId, userId, status: 'ACTIVE' },
      select: { role: true, extraPermissions: true },
    });
  }

  private async requireManage(userId: string, churchId: string) {
    if (!canManagePeople(await this.membership(userId, churchId))) {
      throw new ForbiddenException('Permissão insuficiente.');
    }
  }

  // Só pessoas sem conta: quem tem conta cuida dos próprios dados no perfil.
  private async find(churchId: string, id: string): Promise<Person> {
    const person = await this.prisma.member.findFirst({
      where: { id, churchId, userId: null, status: 'ACTIVE' },
      select: PERSON_SELECT,
    });
    if (!person) throw new NotFoundException('Pessoa não encontrada.');
    return person;
  }

  private parseBirthday(value?: string | null): Date | null {
    if (!value) return null;
    // Meio-dia em UTC, como o app grava, para o dia não mudar com o fuso.
    const date = new Date(`${value}T12:00:00.000Z`);
    const valid =
      !Number.isNaN(+date) && date.toISOString().slice(0, 10) === value;
    const today = new Date().toISOString().slice(0, 10);
    if (!valid || value > today || value < '1900-01-01') {
      throw new BadRequestException('Data de nascimento inválida.');
    }
    return date;
  }

  private checkGuardian(
    minor: boolean,
    name?: string | null,
    phone?: string | null,
  ) {
    if (minor && (!name || !phone)) {
      throw new BadRequestException(
        'Informe o nome e o telefone do responsável de quem tem menos de 18 anos.',
      );
    }
  }

  private checkConsent(minor: boolean, consent?: boolean) {
    if (consent === true) return;
    throw new BadRequestException(
      minor
        ? 'Confirme que o responsável autorizou o cadastro.'
        : 'Confirme que a pessoa concordou com o cadastro.',
    );
  }

  private pick(dto: UpdatePersonDto) {
    return Object.fromEntries(
      FIELDS.filter((k) => dto[k] !== undefined).map((k) => [k, dto[k]]),
    ) as Partial<Record<(typeof FIELDS)[number], string | null>>;
  }

  private toClient({ cellLinks, ...person }: Person) {
    return {
      ...person,
      name: person.fullName,
      hasAccount: false,
      isMinor: isMinor(person.birthday),
      cells: cellLinks.map((l) => l.cell),
    };
  }
}
