import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { expect, it, vi } from 'vitest';
import { ServiceDesk } from './service-desk.js';
import { guide } from './support-guide.js';
import type { StaffAiService } from './staff-ai.service.js';

it('keeps support scoped through AI, handoff, escalation and a concurrent reply', async () => {
  const db = new PrismaClient();
  const answer = vi.fn(async () => guide[0]);
  const desk = new ServiceDesk(db, { answer } as unknown as StaffAiService);
  const p = randomUUID(),
    id = randomUUID(),
    outlet = randomUUID();
  async function staff(role: string, outletId?: string) {
    const user = {
      id: randomUUID(),
      name: role,
      email: randomUUID() + '@example.test',
      propertyId: p,
    };
    const assignment = { role, propertyId: p, outletId };
    await db.user.create({ data: { ...user, roleAssignments: { create: assignment } } });
    return { ...user, roles: [assignment] };
  }
  try {
    await db.property.create({ data: { id: p, name: 'Desk test' } });
    await db.outlet.create({
      data: { id: outlet, propertyId: p, nameI18n: { en: 'Restaurant' }, type: 'restaurant' },
    });
    const reporter = await staff('cashier', outlet),
      lead = await staff('supervisor', outlet),
      other = await staff('supervisor', randomUUID()),
      manager = await staff('hotel_manager'),
      owner = await staff('group_admin');
    await expect(desk.routes(p, reporter)).rejects.toThrow();
    await desk.routes(p, owner, { staff: reporter.id, supervisor: lead.id });
    const input = {
      id,
      subject: 'Void',
      outlet,
      category: 'Service',
      priority: 'Normal',
      message: 'How do I void order 123456?',
      mode: 'assistant',
    } as const;
    await desk.create(p, reporter, input);
    await desk.create(p, reporter, input);
    expect(answer).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(answer.mock.calls)).not.toContain('123456');
    expect((await desk.inbox(p, lead)).tickets).toHaveLength(0);
    await desk.change(p, reporter, id, { action: 'handoff', revision: 1 });
    expect((await desk.detail(p, lead, id)).ticket.assignee).toBe(lead.id);
    await expect(desk.detail(p, other, id)).rejects.toThrow();
    await expect(desk.change(p, reporter, id, { action: 'claim', revision: 2 })).rejects.toThrow();
    const replies = await Promise.allSettled(
      ['Hello', 'Hi'].map((message) =>
        desk.change(p, lead, id, { revision: 2, action: 'reply', message }),
      ),
    );
    expect(replies.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    await desk.change(p, reporter, id, {
      revision: 3,
      action: 'escalate',
      message: 'Needs a manager',
    });
    await expect(desk.detail(p, lead, id)).rejects.toThrow();
    await desk.change(p, manager, id, { revision: 4, action: 'resolve', message: 'Resolved' });
    await desk.change(p, reporter, id, { revision: 5, action: 'close' });
    expect((await desk.detail(p, reporter, id)).messages).toHaveLength(8);
    await desk.change(p, reporter, id, { revision: 6, action: 'reopen', message: 'Follow up' });
    await desk.create(p, reporter, { ...input, id: randomUUID(), priority: 'Urgent' });
    expect(answer).toHaveBeenCalledTimes(1);
    expect((await desk.inbox(p, reporter)).tickets).toHaveLength(2);
    await expect(desk.detail(p, lead, id)).rejects.toThrow();
    await desk.routes(p, owner, { staff: reporter.id, supervisor: null });
    const stock = await staff('stock_keeper', outlet),
      accounts = await staff('accountant', outlet);
    const stockId = randomUUID(),
      paymentId = randomUUID();
    await desk.create(p, reporter, { ...input, id: stockId, category: 'Stock', mode: 'human' });
    await desk.create(p, reporter, {
      ...input,
      id: paymentId,
      category: 'Payments',
      message: 'Need my supervisor',
    });
    expect((await desk.inbox(p, stock)).tickets.map((t) => t.id)).toEqual([stockId]);
    expect((await desk.inbox(p, accounts)).tickets.map((t) => t.id)).toEqual([paymentId]);
    await expect(
      desk.change(p, lead, stockId, {
        revision: 1,
        action: 'transfer',
        message: 'Review',
        target: accounts.id,
      }),
    ).rejects.toThrow();
    await desk.change(p, lead, stockId, {
      revision: 1,
      action: 'transfer',
      message: 'Review',
      target: stock.id,
    });
    await desk.change(p, stock, stockId, {
      revision: 2,
      action: 'reply',
      message: 'Checking the count',
    });
    await db.roleAssignment.updateMany({
      where: { userId: stock.id },
      data: { scope: 'unassigned' },
    });
    await expect(desk.detail(p, stock, stockId)).rejects.toThrow();
  } finally {
    await db.$disconnect();
  }
});
