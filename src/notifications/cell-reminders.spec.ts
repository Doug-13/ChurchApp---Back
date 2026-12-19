jest.mock('../auth/firebase-admin', () => ({ initFirebaseAdmin: jest.fn(), admin: {} }));

import { NotificationsService } from './notifications.service';

function makeService(opts: { already?: boolean } = {}) {
  const prisma: any = {
    cell: {
      findMany: jest.fn().mockResolvedValue([
        {
          id: 'c1', churchId: 'ch1', name: 'Célula Vida', meetingDay: 'Quarta', meetingTime: '20:00',
          leader: { userId: 'u-leader' }, viceLeader: null,
          members: [{ member: { userId: 'u1' } }, { member: { userId: null } }],
        },
        {
          id: 'c2', churchId: 'ch1', name: 'Célula Sábado', meetingDay: 'Sábado', meetingTime: null,
          leader: { userId: 'u9' }, viceLeader: null, members: [],
        },
      ]),
    },
    notification: {
      findFirst: jest.fn().mockResolvedValue(opts.already ? { id: 'n' } : null),
      create: jest.fn().mockResolvedValue({}),
    },
    churchMember: {
      findMany: jest.fn().mockResolvedValue([{ userId: 'u-leader' }, { userId: 'u1' }]),
    },
    pushDevice: { findMany: jest.fn().mockResolvedValue([]) },
  };
  return { service: new NotificationsService(prisma), prisma };
}

// 2026-12-23 é uma quarta-feira; 15h UTC = 12h em Brasília.
const WEDNESDAY = new Date('2026-12-23T15:00:00Z');

describe('sendCellMeetingReminders', () => {
  it('avisa só as células que se reúnem hoje, para membros ativos', async () => {
    const { service, prisma } = makeService();
    const res = await service.sendCellMeetingReminders(WEDNESDAY);

    expect(res).toMatchObject({ cellsNotified: 1, created: 2 });
    expect(prisma.notification.create).toHaveBeenCalledTimes(2);
    expect(prisma.notification.create.mock.calls[0][0].data).toMatchObject({
      type: 'CELL_MEETING', refType: 'cell', refId: 'c1', title: 'Hoje tem reunião: Célula Vida',
    });
  });

  it('não repete o lembrete no mesmo dia', async () => {
    const { service, prisma } = makeService({ already: true });
    const res = await service.sendCellMeetingReminders(WEDNESDAY);

    expect(res.created).toBe(0);
    expect(prisma.notification.create).not.toHaveBeenCalled();
  });
});
