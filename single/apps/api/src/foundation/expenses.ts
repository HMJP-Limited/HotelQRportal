import type { Expense } from '@prisma/client';
import {
  type Ctx,
  type Data,
  type Tx,
  requireThat,
  lookup,
  save,
  amount,
  current,
} from './model.js';
import { lock } from './finance.js';

export async function expenseDetails(c: Ctx, v: Data) {
  const expense = await c.tx.expense.findFirst({ where: { id: v.expense, propertyId: c.p } });
  requireThat(
    expense &&
      expense.currency === c.currency &&
      expense.status === (v.operation === 'Approve' ? 'submitted' : 'approved'),
    'Check the expense, decision and currency',
  );
  requireThat(expense.amountMinor === amount(v.total), 'Check the requested expense amount');
  return expense;
}
export async function expenseRelease(c: Ctx, v: Data, id: string) {
  const expense = await expenseDetails(c, v);
  requireThat(
    ![expense.createdBy, expense.submittedBy].includes(c.who),
    'The creator and submitter cannot release the expense',
  );
  const policy = lookup(c, 'Policy', 'Expenses');
  requireThat(policy, 'Ask the owner to set an Expenses approval route first');
  return save(
    c,
    'Expense',
    v.expense,
    { ...v, version: expense.updatedAt.toISOString(), route: String(policy.revision) },
    id,
  );
}
// Optional per-property additional review. The existing Finance decision, cash
// validations and audit workflow continue to run in the original transaction.
export async function expenseGuard(tx: Tx, e: Expense, operation: string, actor: string) {
  await lock(tx, e.propertyId);
  const [policy] = await tx.$queryRaw<
    { revision: number }[]
  >`select revision from hotel_controls where property_id=${e.propertyId} and kind='Policy' and code='Expenses'`;
  if (!policy) return;
  requireThat(
    ![e.createdBy, e.submittedBy].includes(actor),
    'The creator or submitter cannot complete a routed expense',
  );
  current(
    (await tx.expense.findUnique({ where: { id: e.id } }))?.updatedAt.getTime() ===
      e.updatedAt.getTime(),
  );
  const used =
    await tx.$executeRaw`delete from hotel_controls where property_id=${e.propertyId} and kind='Expense' and code=${e.id} and data->>'operation'=${operation} and data->>'version'=${e.updatedAt.toISOString()} and data->>'route'=${String(policy.revision)}`;
  requireThat(used, 'Obtain an independent expense release in Hotel controls first');
}
