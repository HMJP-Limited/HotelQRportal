import { authority } from '../auth/business-policy.js';
import { accountOrders } from './account-orders.js';
import { accountDashboard } from './account-dashboard.js';
import { expenseGuard } from '../foundation/expenses.js';
import { hotelTrading } from './trading.js';
import { seal } from './pos-summary.js';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaClient, type Prisma } from '@prisma/client';
import type {
  BusinessDayQuery,
  CloseBusinessDay,
  CreateBudget,
  CreateCashMovement,
  CreateExpense,
  CreateExpenseCategory,
  CreateRecurringExpense,
  CreateSupplier,
  DecideExpense,
  ExpenseRange,
  OpenBusinessDay,
  UpdateBudget,
  UpdateExpense,
  UpdateExpenseCategory,
  UpdateRecurringExpense,
  UpdateSupplier,
} from '@hotelqr/contracts';
import { AuditService } from '../audit/audit.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

const COMPLETED_ORDER_STATUSES = ['delivered', 'completed', 'completed_with_comp'];

@Injectable()
export class FinanceService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
  ) {}

  orders(actor: StaffUserData, query: unknown) {
    return accountOrders(this.prisma, actor, query);
  }

  dashboard(actor: StaffUserData, query: unknown) {
    return accountDashboard(this.prisma, actor, query);
  }
  async workspace(actor: StaffUserData) {
    const roles = actor.roles.filter(
      (r) =>
        ['manager', 'accountant', 'property_admin'].includes(r.role) ||
        (r.role === 'group_admin' && !r.outletId),
    );
    const owners = roles.filter((r) => r.role === 'group_admin');
    const groups = owners.length
      ? await this.prisma.property.findMany({
          where: { id: { in: owners.map((r) => r.propertyId) } },
          select: { groupId: true },
        })
      : [];
    const groupIds = groups.flatMap((g) => (g.groupId ? [g.groupId] : []));
    const properties = await this.prisma.property.findMany({
      where: {
        OR: [{ id: { in: roles.map((r) => r.propertyId) } }, { groupId: { in: groupIds } }],
      },
      select: { id: true, name: true, baseCurrency: true, timeZone: true },
      orderBy: { name: 'asc' },
    });
    const outlets = await this.prisma.outlet.findMany({
      where: {
        OR: [
          ...roles.map((r) => ({
            propertyId: r.propertyId,
            ...(r.outletId ? { id: r.outletId } : {}),
          })),
          { property: { groupId: { in: groupIds } } },
        ],
      },
      select: { id: true, propertyId: true, nameI18n: true, status: true },
      orderBy: { id: 'asc' },
    });
    return { properties, outlets };
  }

  async listCategories(propertyId: string, actor: StaffUserData, outletId?: string) {
    await this.assertPropertyAccess(
      actor,
      propertyId,
      ['accountant', 'manager', 'property_admin', 'group_admin'],
      outletId,
    );
    return this.prisma.expenseCategory.findMany({
      where: { propertyId },
      include: {
        _count: { select: { expenses: { where: { outletId } }, budgets: { where: { outletId } } } },
      },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });
  }

  async createCategory(input: CreateExpenseCategory, actor: StaffUserData) {
    await this.assertPropertyAccess(actor, input.propertyId, ['property_admin', 'group_admin']);
    try {
      const category = await this.prisma.expenseCategory.create({
        data: { ...input, code: input.code.toLowerCase(), description: input.description ?? null },
      });
      await this.log(
        actor,
        input.propertyId,
        'expense_category.created',
        'expense_category',
        category.id,
        undefined,
        category,
      );
      return category;
    } catch (error: any) {
      if (error?.code === 'P2002')
        throw new ConflictException('Expense category code already exists');
      throw error;
    }
  }

  async updateCategory(id: string, input: UpdateExpenseCategory, actor: StaffUserData) {
    const existing = await this.requireExpenseCategory(id);
    await this.assertPropertyAccess(actor, existing.propertyId, ['property_admin', 'group_admin']);
    try {
      const updated = await this.prisma.expenseCategory.update({
        where: { id },
        data: { ...input, ...(input.code ? { code: input.code.toLowerCase() } : {}) },
      });
      await this.log(
        actor,
        existing.propertyId,
        'expense_category.updated',
        'expense_category',
        id,
        existing,
        updated,
      );
      return updated;
    } catch (error: any) {
      if (error?.code === 'P2002')
        throw new ConflictException('Expense category code already exists');
      throw error;
    }
  }

  async listSuppliers(propertyId: string, actor: StaffUserData, outletId?: string) {
    await this.assertPropertyAccess(
      actor,
      propertyId,
      ['accountant', 'manager', 'property_admin', 'group_admin'],
      outletId,
    );
    return this.prisma.supplier.findMany({ where: { propertyId }, orderBy: { name: 'asc' } });
  }

  async createSupplier(input: CreateSupplier, actor: StaffUserData) {
    await this.assertPropertyAccess(actor, input.propertyId, ['property_admin', 'group_admin']);
    try {
      const supplier = await this.prisma.supplier.create({ data: this.cleanNullable(input) });
      await this.log(
        actor,
        input.propertyId,
        'supplier.created',
        'supplier',
        supplier.id,
        undefined,
        this.safeSupplier(supplier),
      );
      return supplier;
    } catch (error: any) {
      if (error?.code === 'P2002') throw new ConflictException('Supplier name already exists');
      throw error;
    }
  }

  async updateSupplier(id: string, input: UpdateSupplier, actor: StaffUserData) {
    const existing = await this.prisma.supplier.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Supplier not found');
    await this.assertPropertyAccess(actor, existing.propertyId, ['property_admin', 'group_admin']);
    try {
      const updated = await this.prisma.supplier.update({
        where: { id },
        data: this.cleanNullable(input),
      });
      await this.log(
        actor,
        existing.propertyId,
        'supplier.updated',
        'supplier',
        id,
        this.safeSupplier(existing),
        this.safeSupplier(updated),
      );
      return updated;
    } catch (error: any) {
      if (error?.code === 'P2002') throw new ConflictException('Supplier name already exists');
      throw error;
    }
  }

  async listExpenses(range: ExpenseRange, actor: StaffUserData) {
    await this.assertPropertyAccess(
      actor,
      range.propertyId,
      ['accountant', 'manager', 'property_admin', 'group_admin'],
      range.outletId,
    );
    const { start, end } = this.range(range.from, range.to);
    return this.prisma.expense.findMany({
      where: {
        propertyId: range.propertyId,
        incurredOn: { gte: start, lt: end },
        ...(range.outletId ? { outletId: range.outletId } : {}),
        ...(range.categoryId ? { categoryId: range.categoryId } : {}),
        ...(range.status ? { status: range.status } : {}),
      },
      include: { category: true, supplier: true, outlet: true, businessDay: true },
      orderBy: [{ incurredOn: 'desc' }, { createdAt: 'desc' }],
      take: 1000,
    });
  }

  async createExpense(input: CreateExpense, actor: StaffUserData) {
    await this.assertPropertyAccess(
      actor,
      input.propertyId,
      ['accountant', 'manager', 'property_admin', 'group_admin'],
      input.outletId ?? undefined,
    );
    await this.validateExpenseReferences(input.propertyId, input);
    const expense = await this.prisma.expense.create({
      data: {
        ...this.cleanNullable(input),
        incurredOn: this.date(input.incurredOn),
        createdBy: actor.id,
        status: 'draft',
      },
      include: { category: true, supplier: true, outlet: true },
    });
    await this.log(
      actor,
      input.propertyId,
      'expense.created',
      'expense',
      expense.id,
      undefined,
      this.expenseEvidence(expense),
    );
    return expense;
  }

  async updateExpense(id: string, input: UpdateExpense, actor: StaffUserData) {
    const existing = await this.requireExpense(id);
    await this.assertPropertyAccess(
      actor,
      existing.propertyId,
      ['accountant', 'manager', 'property_admin', 'group_admin'],
      existing.outletId ?? undefined,
    );
    if (!['draft', 'rejected'].includes(existing.status)) {
      throw new ConflictException('Only draft or rejected expenses can be edited');
    }
    const effective = {
      outletId: input.outletId === undefined ? existing.outletId : input.outletId,
      categoryId: input.categoryId ?? existing.categoryId,
      supplierId: input.supplierId === undefined ? existing.supplierId : input.supplierId,
      recurringExpenseId:
        input.recurringExpenseId === undefined
          ? existing.recurringExpenseId
          : input.recurringExpenseId,
      businessDayId:
        input.businessDayId === undefined ? existing.businessDayId : input.businessDayId,
      currency: input.currency ?? existing.currency,
    };
    await this.validateExpenseReferences(existing.propertyId, effective);
    const updated = await this.prisma.expense.update({
      where: { id },
      data: {
        ...this.cleanNullable(input),
        ...(input.incurredOn ? { incurredOn: this.date(input.incurredOn) } : {}),
        status: 'draft',
        submittedBy: null,
        submittedAt: null,
        decidedBy: null,
        decidedAt: null,
        decisionReason: null,
      },
    });
    await this.log(
      actor,
      existing.propertyId,
      'expense.updated',
      'expense',
      id,
      this.expenseEvidence(existing),
      this.expenseEvidence(updated),
    );
    return updated;
  }

  async submitExpense(id: string, actor: StaffUserData) {
    const existing = await this.requireExpense(id);
    await this.assertPropertyAccess(
      actor,
      existing.propertyId,
      ['accountant', 'manager', 'property_admin', 'group_admin'],
      existing.outletId ?? undefined,
    );
    if (!['draft', 'rejected'].includes(existing.status)) {
      throw new ConflictException('Only a draft or rejected expense can be submitted');
    }
    const updated = await this.prisma.expense.updateMany({
      where: { id, status: { in: ['draft', 'rejected'] } },
      data: { status: 'submitted', submittedBy: actor.id, submittedAt: new Date() },
    });
    if (updated.count !== 1) throw new ConflictException('Expense changed; refresh and retry');
    const result = await this.requireExpense(id);
    await this.log(
      actor,
      existing.propertyId,
      'expense.submitted',
      'expense',
      id,
      this.expenseEvidence(existing),
      this.expenseEvidence(result),
    );
    return result;
  }

  async decideExpense(id: string, input: DecideExpense, actor: StaffUserData) {
    const existing = await this.requireExpense(id);
    await this.assertPropertyAccess(actor, existing.propertyId, ['property_admin', 'group_admin']);
    if (input.decision === 'void') return this.voidExpense(existing, input.reason, actor);
    if (existing.status !== 'submitted')
      throw new ConflictException('Only submitted expenses can be decided');
    if (
      input.decision === 'approve' &&
      existing.createdBy === actor.id &&
      !authority(actor, existing.propertyId)
    ) {
      throw new ForbiddenException('The expense creator cannot approve the same expense');
    }
    if (input.decision === 'approve') await this.validateCashExpense(existing);
    const status = input.decision === 'approve' ? 'approved' : 'rejected';
    const result = await this.prisma.$transaction(async (tx) => {
      if (status === 'approved') await expenseGuard(tx, existing, 'Approve', actor.id);
      const changed = await tx.expense.updateMany({
        where: { id, status: 'submitted' },
        data: {
          status,
          decidedBy: actor.id,
          decidedAt: new Date(),
          decisionReason: input.reason,
        },
      });
      if (changed.count !== 1) throw new ConflictException('Expense changed; refresh and retry');
      if (status === 'approved' && existing.paymentMethod === 'cash') {
        await tx.cashMovement.create({
          data: {
            businessDayId: existing.businessDayId!,
            expenseId: existing.id,
            type: 'cash_expense',
            signedAmountMinor: -existing.amountMinor,
            reason: existing.remarks,
            reference: existing.reference,
            actorId: actor.id,
          },
        });
      }
      return tx.expense.findUniqueOrThrow({
        where: { id },
        include: { category: true, supplier: true, businessDay: true },
      });
    });
    await this.log(
      actor,
      existing.propertyId,
      `expense.${status}`,
      'expense',
      id,
      this.expenseEvidence(existing),
      this.expenseEvidence(result),
      input.reason,
    );
    return result;
  }

  async listRecurring(propertyId: string, actor: StaffUserData, outletId?: string) {
    await this.assertPropertyAccess(
      actor,
      propertyId,
      ['accountant', 'manager', 'property_admin', 'group_admin'],
      outletId,
    );
    return this.prisma.recurringExpense.findMany({
      where: { propertyId, ...(outletId ? { OR: [{ outletId }, { outletId: null }] } : {}) },
      include: { category: true, supplier: true, outlet: true },
      orderBy: [{ isActive: 'desc' }, { nextDueOn: 'asc' }],
    });
  }

  async createRecurring(input: CreateRecurringExpense, actor: StaffUserData) {
    await this.assertPropertyAccess(actor, input.propertyId, ['property_admin', 'group_admin']);
    await this.validateExpenseReferences(input.propertyId, input);
    const recurring = await this.prisma.recurringExpense.create({
      data: {
        ...this.cleanNullable(input),
        startsOn: this.date(input.startsOn),
        endsOn: input.endsOn ? this.date(input.endsOn) : null,
        nextDueOn: this.date(input.nextDueOn),
        createdBy: actor.id,
      },
    });
    await this.log(
      actor,
      input.propertyId,
      'recurring_expense.created',
      'recurring_expense',
      recurring.id,
      undefined,
      recurring,
    );
    return recurring;
  }

  async updateRecurring(id: string, input: UpdateRecurringExpense, actor: StaffUserData) {
    const existing = await this.prisma.recurringExpense.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Recurring expense not found');
    await this.assertPropertyAccess(actor, existing.propertyId, ['property_admin', 'group_admin']);
    await this.validateExpenseReferences(existing.propertyId, {
      outletId: input.outletId === undefined ? existing.outletId : input.outletId,
      categoryId: input.categoryId ?? existing.categoryId,
      supplierId: input.supplierId === undefined ? existing.supplierId : input.supplierId,
      currency: input.currency ?? existing.currency,
    });
    const updated = await this.prisma.recurringExpense.update({
      where: { id },
      data: {
        ...this.cleanNullable(input),
        ...(input.startsOn ? { startsOn: this.date(input.startsOn) } : {}),
        ...(input.endsOn !== undefined
          ? { endsOn: input.endsOn ? this.date(input.endsOn) : null }
          : {}),
        ...(input.nextDueOn ? { nextDueOn: this.date(input.nextDueOn) } : {}),
      },
    });
    await this.log(
      actor,
      existing.propertyId,
      'recurring_expense.updated',
      'recurring_expense',
      id,
      existing,
      updated,
    );
    return updated;
  }

  async generateRecurring(propertyId: string, through: string, actor: StaffUserData) {
    await this.assertPropertyAccess(actor, propertyId, ['property_admin', 'group_admin']);
    const throughDate = this.date(through);
    const schedules = await this.prisma.recurringExpense.findMany({
      where: { propertyId, isActive: true, nextDueOn: { lte: throughDate } },
      orderBy: { nextDueOn: 'asc' },
    });
    let generated = 0;
    await this.prisma.$transaction(async (tx) => {
      for (const schedule of schedules) {
        let due = schedule.nextDueOn;
        let guard = 0;
        while (due <= throughDate && (!schedule.endsOn || due <= schedule.endsOn)) {
          if (++guard > 366)
            throw new BadRequestException('Recurring generation window is too large');
          const created = await tx.expense.createMany({
            data: [
              {
                propertyId,
                outletId: schedule.outletId,
                categoryId: schedule.categoryId,
                supplierId: schedule.supplierId,
                recurringExpenseId: schedule.id,
                recurringOccurrenceOn: due,
                incurredOn: due,
                amountMinor: schedule.amountMinor,
                currency: schedule.currency,
                paymentMethod: 'bank',
                remarks: schedule.remarks ?? schedule.name,
                status: 'draft',
                createdBy: actor.id,
              },
            ],
            skipDuplicates: true,
          });
          generated += created.count;
          due = this.nextOccurrence(
            due,
            schedule.frequency,
            schedule.interval,
            schedule.dayOfMonth,
          );
        }
        await tx.recurringExpense.update({
          where: { id: schedule.id },
          data: { nextDueOn: due, isActive: schedule.endsOn ? due <= schedule.endsOn : true },
        });
      }
    });
    await this.log(
      actor,
      propertyId,
      'recurring_expense.generated',
      'property',
      propertyId,
      undefined,
      { through, schedules: schedules.length, generated },
    );
    return { propertyId, through, schedules: schedules.length, generated };
  }

  async listBudgets(propertyId: string, actor: StaffUserData, outletId?: string) {
    await this.assertPropertyAccess(
      actor,
      propertyId,
      ['accountant', 'manager', 'property_admin', 'group_admin'],
      outletId,
    );
    return this.prisma.budget.findMany({
      where: { propertyId, ...(outletId ? { OR: [{ outletId }, { outletId: null }] } : {}) },
      include: { category: true, outlet: true },
      orderBy: [{ periodStart: 'desc' }, { name: 'asc' }],
    });
  }

  async createBudget(input: CreateBudget, actor: StaffUserData) {
    await this.assertPropertyAccess(actor, input.propertyId, ['property_admin', 'group_admin']);
    await this.validateExpenseReferences(input.propertyId, input);
    await this.assertNoDuplicateBudget(input.propertyId, input);
    let budget;
    try {
      budget = await this.prisma.budget.create({
        data: {
          ...this.cleanNullable(input),
          periodStart: this.date(input.periodStart),
          periodEnd: this.date(input.periodEnd),
          createdBy: actor.id,
        },
      });
    } catch (error: any) {
      if (error?.code === 'P2002')
        throw new ConflictException('A budget already exists for this scope and period');
      throw error;
    }
    await this.log(
      actor,
      input.propertyId,
      'budget.created',
      'budget',
      budget.id,
      undefined,
      budget,
    );
    return budget;
  }

  async updateBudget(id: string, input: UpdateBudget, actor: StaffUserData) {
    const existing = await this.prisma.budget.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Budget not found');
    await this.assertPropertyAccess(actor, existing.propertyId, ['property_admin', 'group_admin']);
    const effective = {
      outletId: input.outletId === undefined ? existing.outletId : input.outletId,
      categoryId: input.categoryId === undefined ? existing.categoryId : input.categoryId,
      currency: input.currency ?? existing.currency,
      periodStart: input.periodStart ?? this.dateText(existing.periodStart),
      periodEnd: input.periodEnd ?? this.dateText(existing.periodEnd),
    };
    await this.validateExpenseReferences(existing.propertyId, effective);
    await this.assertNoDuplicateBudget(existing.propertyId, effective, id);
    let updated;
    try {
      updated = await this.prisma.budget.update({
        where: { id },
        data: {
          ...this.cleanNullable(input),
          ...(input.periodStart ? { periodStart: this.date(input.periodStart) } : {}),
          ...(input.periodEnd ? { periodEnd: this.date(input.periodEnd) } : {}),
        },
      });
    } catch (error: any) {
      if (error?.code === 'P2002')
        throw new ConflictException('A budget already exists for this scope and period');
      throw error;
    }
    await this.log(actor, existing.propertyId, 'budget.updated', 'budget', id, existing, updated);
    return updated;
  }

  async report(range: ExpenseRange, actor: StaffUserData) {
    await this.assertPropertyAccess(
      actor,
      range.propertyId,
      ['accountant', 'manager', 'property_admin', 'group_admin'],
      range.outletId,
    );
    const { start, end } = this.range(range.from, range.to);
    const property = await this.prisma.property.findUniqueOrThrow({
      where: { id: range.propertyId },
    });
    const [expenses, budgets] = await Promise.all([
      this.prisma.expense.findMany({
        where: {
          propertyId: range.propertyId,
          currency: property.baseCurrency,
          status: 'approved',
          incurredOn: { gte: start, lt: end },
          ...(range.outletId ? { outletId: range.outletId } : {}),
          ...(range.categoryId ? { categoryId: range.categoryId } : {}),
        },
        include: { category: true, outlet: true },
      }),
      this.prisma.budget.findMany({
        where: {
          propertyId: range.propertyId,
          currency: property.baseCurrency,
          periodStart: { lt: end },
          periodEnd: { gte: start },
          ...(range.outletId ? { OR: [{ outletId: range.outletId }, { outletId: null }] } : {}),
        },
        include: { category: true, outlet: true },
      }),
    ]);
    const expenseTotalMinor = expenses.reduce((sum, expense) => sum + expense.amountMinor, 0);
    const trading = await hotelTrading(
      this.prisma,
      range.propertyId,
      property.timeZone,
      property.baseCurrency,
      range.from,
      range.to,
      range.outletId,
      range.categoryId,
    );
    const revenueMinor = trading.netRevenueMinor,
      costOfGoodsMinor = trading.verifiedCostMinor,
      missingCostLines = trading.missing;
    const byCategory = new Map<
      string,
      { categoryId: string; name: string; amountMinor: number; count: number }
    >();
    const daily = new Map<string, number>();
    for (const expense of expenses) {
      const value = byCategory.get(expense.categoryId) ?? {
        categoryId: expense.categoryId,
        name: expense.category.name,
        amountMinor: 0,
        count: 0,
      };
      value.amountMinor += expense.amountMinor;
      value.count += 1;
      byCategory.set(expense.categoryId, value);
      const day = this.dateText(expense.incurredOn);
      daily.set(day, (daily.get(day) ?? 0) + expense.amountMinor);
    }
    return {
      propertyId: range.propertyId,
      currency: property.baseCurrency,
      from: range.from,
      to: range.to,
      revenueMinor,
      costOfGoodsMinor,
      trading,
      grossProfitMinor: trading.grossProfitMinor,
      operatingExpenseMinor: expenseTotalMinor,
      operatingContributionMinor: trading.operatingEstimateMinor,
      missingCostLines,
      expenseCount: expenses.length,
      byCategory: [...byCategory.values()].sort((a, b) => b.amountMinor - a.amountMinor),
      daily: [...daily.entries()]
        .map(([date, amountMinor]) => ({ date, amountMinor }))
        .sort((a, b) => a.date.localeCompare(b.date)),
      budgets: budgets.map((budget) => {
        const spentMinor = expenses
          .filter(
            (expense) =>
              (!budget.outletId || expense.outletId === budget.outletId) &&
              (!budget.categoryId || expense.categoryId === budget.categoryId),
          )
          .reduce((sum, expense) => sum + expense.amountMinor, 0);
        return {
          ...budget,
          spentMinor,
          remainingMinor: budget.amountMinor - spentMinor,
          utilization: budget.amountMinor ? spentMinor / budget.amountMinor : 0,
        };
      }),
    };
  }

  async listBusinessDays(query: BusinessDayQuery, actor: StaffUserData) {
    await this.assertPropertyAccess(
      actor,
      query.propertyId,
      ['front_desk', 'waiter', 'accountant', 'manager', 'property_admin', 'group_admin'],
      query.outletId,
    );
    return this.prisma.businessDay.findMany({
      where: {
        propertyId: query.propertyId,
        ...(query.outletId ? { outletId: query.outletId } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.from || query.to
          ? {
              businessDate: {
                ...(query.from ? { gte: this.date(query.from) } : {}),
                ...(query.to ? { lte: this.date(query.to) } : {}),
              },
            }
          : {}),
      },
      include: {
        outlet: true,
        opener: { select: { id: true, name: true } },
        closer: { select: { id: true, name: true } },
      },
      orderBy: [{ businessDate: 'desc' }, { openedAt: 'desc' }],
      take: 370,
    });
  }

  async openBusinessDay(input: OpenBusinessDay, actor: StaffUserData) {
    await this.assertPropertyAccess(
      actor,
      input.propertyId,
      ['front_desk', 'accountant', 'manager', 'property_admin', 'group_admin'],
      input.outletId,
    );
    const outlet = await this.prisma.outlet.findUnique({
      where: { id: input.outletId },
      include: { property: true },
    });
    if (!outlet || outlet.propertyId !== input.propertyId)
      throw new BadRequestException('Outlet must belong to the property');
    if (outlet.property.baseCurrency !== input.currency)
      throw new BadRequestException('Business-day currency must match the property base currency');
    try {
      const day = await this.prisma.businessDay.create({
        data: {
          propertyId: input.propertyId,
          outletId: input.outletId,
          businessDate: this.date(input.businessDate),
          openingFloatMinor: input.openingFloatMinor,
          currency: input.currency,
          openingNotes: input.notes ?? null,
          openedBy: actor.id,
        },
      });
      await this.log(
        actor,
        input.propertyId,
        'business_day.opened',
        'business_day',
        day.id,
        undefined,
        day,
        input.notes ?? undefined,
      );
      return day;
    } catch (error: any) {
      if (error?.code === 'P2002')
        throw new ConflictException('This outlet already has an open or duplicate business day');
      throw error;
    }
  }

  async addCashMovement(id: string, input: CreateCashMovement, actor: StaffUserData) {
    const day = await this.requireBusinessDay(id);
    await this.assertPropertyAccess(
      actor,
      day.propertyId,
      ['front_desk', 'accountant', 'manager', 'property_admin', 'group_admin'],
      day.outletId,
    );
    if (day.status !== 'open')
      throw new ConflictException('Cash movements cannot be added after closeout');
    const incoming =
      input.type === 'paid_in' || (input.type === 'adjustment' && input.direction === 'in');
    const movement = await this.prisma.cashMovement.create({
      data: {
        businessDayId: id,
        type: input.type,
        signedAmountMinor: incoming ? input.amountMinor : -input.amountMinor,
        reason: input.reason,
        reference: input.reference ?? null,
        actorId: actor.id,
      },
    });
    await this.log(
      actor,
      day.propertyId,
      'cash_movement.recorded',
      'business_day',
      id,
      undefined,
      movement,
      input.reason,
    );
    return movement;
  }

  async businessDaySummary(id: string, actor: StaffUserData, at = new Date()) {
    const day = await this.requireBusinessDay(id);
    await this.assertPropertyAccess(
      actor,
      day.propertyId,
      ['front_desk', 'waiter', 'accountant', 'manager', 'property_admin', 'group_admin'],
      day.outletId,
    );
    return this.calculateBusinessDay(day, at);
  }

  async closeBusinessDay(id: string, input: CloseBusinessDay, actor: StaffUserData) {
    const day = await this.requireBusinessDay(id);
    await this.assertPropertyAccess(
      actor,
      day.propertyId,
      ['accountant', 'manager', 'property_admin', 'group_admin'],
      day.outletId,
    );
    const { result, summary } = await this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM business_days WHERE id=${id} FOR UPDATE`;
        const locked = await tx.businessDay.findUniqueOrThrow({ where: { id } });
        const closedAt = locked.closedAt ?? new Date();
        const summary = await this.calculateBusinessDay(locked, closedAt, tx);
        if (locked.status !== 'open') return { result: locked, summary };
        if (await tx.tillShift.count({ where: { businessDayId: id, closedAt: null } }))
          throw new ConflictException('Close all cashier shifts before closing the outlet.');
        const waiting = await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM pos_offline_finance WHERE "propertyId"=${locked.propertyId} AND "outletId"=${locked.outletId} AND "businessDate"=${locked.businessDate}::date AND result IS NULL LIMIT 1`;
        if (waiting.length)
          throw new ConflictException(
            'Reconcile uploaded offline shifts first. Owners can review exceptions in Business days.',
          );
        const result = await tx.businessDay.update({
          where: { id },
          data: {
            status: 'closed',
            expectedClosingCashMinor: summary.expectedClosingCashMinor,
            countedClosingCashMinor: input.countedClosingCashMinor,
            varianceMinor: input.countedClosingCashMinor - summary.expectedClosingCashMinor,
            closedBy: actor.id,
            closedAt,
            closingNotes: input.notes ?? null,
          },
        });
        await seal(tx, result);
        return { result, summary };
      },
      { timeout: 20000 },
    );
    await this.log(
      actor,
      day.propertyId,
      'business_day.closed',
      'business_day',
      id,
      day,
      result,
      input.notes ?? undefined,
    );
    return { ...result, ...summary };
  }

  private async voidExpense(
    existing: Awaited<ReturnType<FinanceService['requireExpense']>>,
    reason: string,
    actor: StaffUserData,
  ) {
    if (existing.status !== 'approved')
      throw new ConflictException('Only an approved expense can be voided');
    const movement =
      existing.paymentMethod === 'cash'
        ? await this.prisma.cashMovement.findUnique({ where: { expenseId: existing.id } })
        : null;
    if (movement) {
      const day = await this.requireBusinessDay(movement.businessDayId);
      if (day.status !== 'open')
        throw new ConflictException(
          'A cash expense cannot be voided after its business day closes',
        );
    }
    const result = await this.prisma.$transaction(async (tx) => {
      await expenseGuard(tx, existing, 'Void', actor.id);
      const changed = await tx.expense.updateMany({
        where: { id: existing.id, status: 'approved' },
        data: {
          status: 'voided',
          decidedBy: actor.id,
          decidedAt: new Date(),
          decisionReason: reason,
        },
      });
      if (changed.count !== 1) throw new ConflictException('Expense changed; refresh and retry');
      if (movement) {
        await tx.cashMovement.create({
          data: {
            businessDayId: movement.businessDayId,
            type: 'adjustment',
            signedAmountMinor: existing.amountMinor,
            reason: `Void expense: ${reason}`,
            reference: existing.id,
            actorId: actor.id,
          },
        });
      }
      return tx.expense.findUniqueOrThrow({ where: { id: existing.id } });
    });
    await this.log(
      actor,
      existing.propertyId,
      'expense.voided',
      'expense',
      existing.id,
      this.expenseEvidence(existing),
      this.expenseEvidence(result),
      reason,
    );
    return result;
  }

  private async calculateBusinessDay(
    day: Awaited<ReturnType<FinanceService['requireBusinessDay']>>,
    at: Date,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const [movements, legacyOrders, shifts] = await Promise.all([
      db.cashMovement.findMany({
        where: { businessDayId: day.id, createdAt: { lte: at } },
        orderBy: { createdAt: 'asc' },
      }),
      db.order.findMany({
        where: {
          outletId: day.outletId,
          paymentMethod: 'cash_on_delivery',
          ...(day.collectionMode === 'explicit' ? { trackCashCollection: false } : {}),
          status: { in: COMPLETED_ORDER_STATUSES },
          deliveredAt: { gte: day.openedAt, lte: at },
        },
        select: { id: true, number: true, totalMinor: true, deliveredAt: true },
      }),
      db.tillShift.findMany({
        where: { businessDayId: day.id },
        orderBy: { openedAt: 'asc' },
        include: {
          payouts: { where: { createdAt: { lte: at } } },
          collections: {
            where: { collectedAt: { lte: at } },
            include: { order: { select: { number: true } } },
          },
        },
      }),
    ]);
    const cashOrders = [
      ...legacyOrders,
      ...shifts.flatMap((shift) =>
        shift.collections.map((collection) => ({
          id: collection.orderId,
          number: collection.order.number,
          totalMinor: collection.amountMinor,
          collectedAt: collection.collectedAt,
          collectorId: collection.collectorId,
          registerName: shift.registerName,
        })),
      ),
    ];
    const refundMinor = shifts.flatMap((s) => s.payouts).reduce((sum, p) => sum + p.amountMinor, 0);
    const cashSalesMinor =
      cashOrders.reduce((sum, order) => sum + order.totalMinor, 0) - refundMinor;
    const movementNetMinor = movements.reduce(
      (sum, movement) => sum + movement.signedAmountMinor,
      0,
    );
    return {
      businessDayId: day.id,
      currency: day.currency,
      openingFloatMinor: day.openingFloatMinor,
      cashSalesMinor,
      refundMinor,
      movementNetMinor,
      expectedClosingCashMinor: day.openingFloatMinor + cashSalesMinor + movementNetMinor,
      shifts: shifts.map(({ collections, ...shift }) => ({
        ...shift,
        collectedMinor: collections.reduce((total, row) => total + row.amountMinor, 0),
      })),
      cashOrders,
      movements,
    };
  }

  private async validateCashExpense(
    expense: Awaited<ReturnType<FinanceService['requireExpense']>>,
  ) {
    if (expense.paymentMethod !== 'cash') return;
    if (!expense.businessDayId)
      throw new BadRequestException('Cash expenses require an open business day');
    const day = await this.requireBusinessDay(expense.businessDayId);
    if (
      day.status !== 'open' ||
      day.propertyId !== expense.propertyId ||
      (expense.outletId && day.outletId !== expense.outletId)
    ) {
      throw new BadRequestException('Cash expense business day must be open and match its scope');
    }
  }

  private async validateExpenseReferences(
    propertyId: string,
    input: {
      outletId?: string | null;
      categoryId?: string | null;
      supplierId?: string | null;
      recurringExpenseId?: string | null;
      businessDayId?: string | null;
      currency?: string;
    },
  ) {
    const [property, outlet, category, supplier, recurring, day] = await Promise.all([
      this.prisma.property.findUnique({ where: { id: propertyId } }),
      input.outletId ? this.prisma.outlet.findUnique({ where: { id: input.outletId } }) : null,
      input.categoryId
        ? this.prisma.expenseCategory.findUnique({ where: { id: input.categoryId } })
        : null,
      input.supplierId
        ? this.prisma.supplier.findUnique({ where: { id: input.supplierId } })
        : null,
      input.recurringExpenseId
        ? this.prisma.recurringExpense.findUnique({ where: { id: input.recurringExpenseId } })
        : null,
      input.businessDayId
        ? this.prisma.businessDay.findUnique({ where: { id: input.businessDayId } })
        : null,
    ]);
    if (!property) throw new NotFoundException('Property not found');
    if (input.currency && input.currency !== property.baseCurrency)
      throw new BadRequestException('Currency must match the property base currency');
    if (input.outletId && (!outlet || outlet.propertyId !== propertyId))
      throw new BadRequestException('Outlet must belong to the property');
    if (input.categoryId && (!category || category.propertyId !== propertyId || !category.isActive))
      throw new BadRequestException('Expense category must be active and belong to the property');
    if (
      input.supplierId &&
      (!supplier || supplier.propertyId !== propertyId || supplier.status !== 'active')
    )
      throw new BadRequestException('Supplier must be active and belong to the property');
    if (input.recurringExpenseId && (!recurring || recurring.propertyId !== propertyId))
      throw new BadRequestException('Recurring expense must belong to the property');
    if (
      input.businessDayId &&
      (!day || day.propertyId !== propertyId || (input.outletId && day.outletId !== input.outletId))
    )
      throw new BadRequestException('Business day must match the expense scope');
  }

  private async assertNoDuplicateBudget(
    propertyId: string,
    input: {
      outletId?: string | null;
      categoryId?: string | null;
      periodStart: string;
      periodEnd: string;
    },
    excludeId?: string,
  ) {
    const duplicate = await this.prisma.budget.findFirst({
      where: {
        propertyId,
        outletId: input.outletId ?? null,
        categoryId: input.categoryId ?? null,
        periodStart: this.date(input.periodStart),
        periodEnd: this.date(input.periodEnd),
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
    });
    if (duplicate) throw new ConflictException('A budget already exists for this scope and period');
  }

  private async assertPropertyAccess(
    actor: StaffUserData,
    propertyId: string,
    roles: string[],
    outletId?: string,
  ) {
    const direct = actor.roles.some(
      (role) =>
        role.propertyId === propertyId &&
        roles.includes(role.role) &&
        (!role.outletId || (role.role !== 'accountant' && !outletId) || role.outletId === outletId),
    );
    if (direct) return;
    if (!roles.includes('group_admin'))
      throw new ForbiddenException('Finance data is outside the assigned property scope');
    const anchors = actor.roles
      .filter((role) => role.role === 'group_admin')
      .map((role) => role.propertyId);
    if (!anchors.length)
      throw new ForbiddenException('Finance data is outside the assigned property scope');
    const properties = await this.prisma.property.findMany({
      where: { id: { in: [...anchors, propertyId] } },
      select: { id: true, groupId: true },
    });
    const target = properties.find((property) => property.id === propertyId);
    if (
      !target?.groupId ||
      !properties.some(
        (property) => anchors.includes(property.id) && property.groupId === target.groupId,
      )
    ) {
      throw new ForbiddenException('Finance data is outside the assigned property scope');
    }
  }

  private requireExpense(id: string) {
    return this.prisma.expense.findUnique({ where: { id } }).then((expense) => {
      if (!expense) throw new NotFoundException('Expense not found');
      return expense;
    });
  }

  private requireExpenseCategory(id: string) {
    return this.prisma.expenseCategory.findUnique({ where: { id } }).then((category) => {
      if (!category) throw new NotFoundException('Expense category not found');
      return category;
    });
  }

  private requireBusinessDay(id: string) {
    return this.prisma.businessDay.findUnique({ where: { id } }).then((day) => {
      if (!day) throw new NotFoundException('Business day not found');
      return day;
    });
  }

  private nextOccurrence(
    current: Date,
    frequency: string,
    interval: number,
    dayOfMonth: number | null,
  ) {
    const next = new Date(current);
    if (frequency === 'daily') next.setUTCDate(next.getUTCDate() + interval);
    else if (frequency === 'weekly') next.setUTCDate(next.getUTCDate() + 7 * interval);
    else if (frequency === 'monthly') {
      next.setUTCDate(1);
      next.setUTCMonth(next.getUTCMonth() + interval);
      const last = new Date(
        Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0),
      ).getUTCDate();
      next.setUTCDate(Math.min(dayOfMonth ?? current.getUTCDate(), last));
    } else {
      next.setUTCFullYear(next.getUTCFullYear() + interval);
    }
    return next;
  }

  private range(from: string, to: string) {
    const start = this.date(from);
    const end = this.date(to);
    end.setUTCDate(end.getUTCDate() + 1);
    const days = (end.getTime() - start.getTime()) / 86_400_000;
    if (days > 366) throw new BadRequestException('Date range cannot exceed 366 days');
    return { start, end };
  }

  private date(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException('Use YYYY-MM-DD');
    const date = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || this.dateText(date) !== value)
      throw new BadRequestException('Invalid calendar date');
    return date;
  }

  private dateText(value: Date) {
    return value.toISOString().slice(0, 10);
  }

  private cleanNullable<T extends object>(value: T): T {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, entry === undefined ? undefined : entry]),
    ) as T;
  }

  private safeSupplier(supplier: { id: string; propertyId: string; name: string; status: string }) {
    return {
      id: supplier.id,
      propertyId: supplier.propertyId,
      name: supplier.name,
      status: supplier.status,
    };
  }

  private expenseEvidence(expense: {
    id: string;
    outletId: string | null;
    categoryId: string;
    supplierId: string | null;
    incurredOn: Date;
    amountMinor: number;
    currency: string;
    paymentMethod: string;
    reference: string | null;
    remarks: string;
    status: string;
  }) {
    return { ...expense, incurredOn: this.dateText(expense.incurredOn) };
  }

  private log(
    actor: StaffUserData,
    propertyId: string,
    action: string,
    targetType: string,
    targetId: string,
    before?: unknown,
    after?: unknown,
    reason?: string,
  ) {
    return this.audit.log({
      actorId: actor.id,
      actorType: 'staff',
      propertyId,
      action,
      targetType,
      targetId,
      before,
      after,
      reason,
    });
  }
}
