import { ScopedTask } from '../staff/tasks.js';
import { Header, Body, Controller, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import {
  BusinessDayQuerySchema,
  CloseBusinessDaySchema,
  CreateBudgetSchema,
  CreateCashMovementSchema,
  CreateExpenseCategorySchema,
  CreateExpenseSchema,
  CreateRecurringExpenseSchema,
  CreateSupplierSchema,
  DecideExpenseSchema,
  ExpenseRangeSchema,
  UpdateBudgetSchema,
  UpdateExpenseCategorySchema,
  UpdateExpenseSchema,
  UpdateRecurringExpenseSchema,
  UpdateSupplierSchema,
  OpenBusinessDaySchema,
  type BusinessDayQuery,
  type CloseBusinessDay,
  type CreateBudget,
  type CreateCashMovement,
  type CreateExpense,
  type CreateExpenseCategory,
  type CreateRecurringExpense,
  type CreateSupplier,
  type DecideExpense,
  type ExpenseRange,
  type OpenBusinessDay,
  type UpdateBudget,
  type UpdateExpense,
  type UpdateExpenseCategory,
  type UpdateRecurringExpense,
  type UpdateSupplier,
} from '@hotelqr/contracts';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { CurrentUser, type StaffUserData } from '../common/decorators/request.decorators.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { FinanceService } from './finance.service.js';

@Controller('api/v1/admin/finance')
@UseGuards(JwtAuthGuard, RolesGuard)
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  @Get('orders')
  @Header('Cache-Control', 'no-store')
  @ScopedTask('accountant', 'finance.read')
  @Roles('accountant', 'manager', 'property_admin', 'group_admin')
  orders(@Query() query: Record<string, string>, @CurrentUser() actor: StaffUserData) {
    return this.finance.orders(actor, query);
  }

  @Get('dashboard')
  @Header('Cache-Control', 'no-store')
  @ScopedTask('accountant', 'finance.read')
  @Roles('accountant', 'manager', 'property_admin', 'group_admin')
  dashboard(@Query() query: Record<string, string>, @CurrentUser() actor: StaffUserData) {
    return this.finance.dashboard(actor, query);
  }

  @Get('workspace')
  @ScopedTask('accountant', 'finance.read', 'finance.expenses')
  @Roles('accountant', 'manager', 'property_admin', 'group_admin')
  workspace(@CurrentUser() actor: StaffUserData) {
    return this.finance.workspace(actor);
  }

  @Get('expense-categories')
  @ScopedTask('accountant', 'finance.read', 'finance.expenses')
  @Roles('accountant', 'manager', 'property_admin', 'group_admin')
  categories(
    @Query('propertyId') propertyId: string,
    @CurrentUser() actor: StaffUserData,
    @Query('outletId') outletId?: string,
  ) {
    return this.finance.listCategories(propertyId, actor, outletId);
  }

  @Post('expense-categories')
  @Roles('property_admin', 'group_admin')
  createCategory(
    @Body(new ZodValidationPipe(CreateExpenseCategorySchema)) body: CreateExpenseCategory,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.finance.createCategory(body, actor);
  }

  @Put('expense-categories/:id')
  @Roles('property_admin', 'group_admin')
  updateCategory(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateExpenseCategorySchema)) body: UpdateExpenseCategory,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.finance.updateCategory(id, body, actor);
  }

  @Get('suppliers')
  @ScopedTask('accountant', 'finance.read', 'finance.expenses')
  @Roles('accountant', 'manager', 'property_admin', 'group_admin')
  suppliers(
    @Query('propertyId') propertyId: string,
    @CurrentUser() actor: StaffUserData,
    @Query('outletId') outletId?: string,
  ) {
    return this.finance.listSuppliers(propertyId, actor, outletId);
  }

  @Post('suppliers')
  @Roles('property_admin', 'group_admin')
  createSupplier(
    @Body(new ZodValidationPipe(CreateSupplierSchema)) body: CreateSupplier,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.finance.createSupplier(body, actor);
  }

  @Put('suppliers/:id')
  @Roles('property_admin', 'group_admin')
  updateSupplier(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateSupplierSchema)) body: UpdateSupplier,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.finance.updateSupplier(id, body, actor);
  }

  @Get('expenses')
  @ScopedTask('accountant', 'finance.read', 'finance.expenses')
  @Roles('accountant', 'manager', 'property_admin', 'group_admin')
  expenses(
    @Query(new ZodValidationPipe(ExpenseRangeSchema)) query: ExpenseRange,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.finance.listExpenses(query, actor);
  }

  @Post('expenses')
  @ScopedTask('accountant', 'finance.expenses')
  @Roles('accountant', 'manager', 'property_admin', 'group_admin')
  createExpense(
    @Body(new ZodValidationPipe(CreateExpenseSchema)) body: CreateExpense,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.finance.createExpense(body, actor);
  }

  @Put('expenses/:id')
  @ScopedTask('accountant', 'finance.expenses')
  @Roles('accountant', 'manager', 'property_admin', 'group_admin')
  updateExpense(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateExpenseSchema)) body: UpdateExpense,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.finance.updateExpense(id, body, actor);
  }

  @Post('expenses/:id/submit')
  @ScopedTask('accountant', 'finance.expenses')
  @Roles('accountant', 'manager', 'property_admin', 'group_admin')
  submitExpense(@Param('id') id: string, @CurrentUser() actor: StaffUserData) {
    return this.finance.submitExpense(id, actor);
  }

  @Post('expenses/:id/decision')
  @Roles('property_admin', 'group_admin')
  decideExpense(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(DecideExpenseSchema)) body: DecideExpense,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.finance.decideExpense(id, body, actor);
  }

  @Get('recurring-expenses')
  @ScopedTask('accountant', 'finance.read', 'finance.expenses')
  @Roles('accountant', 'manager', 'property_admin', 'group_admin')
  recurring(
    @Query('propertyId') propertyId: string,
    @CurrentUser() actor: StaffUserData,
    @Query('outletId') outletId?: string,
  ) {
    return this.finance.listRecurring(propertyId, actor, outletId);
  }

  @Post('recurring-expenses')
  @Roles('property_admin', 'group_admin')
  createRecurring(
    @Body(new ZodValidationPipe(CreateRecurringExpenseSchema)) body: CreateRecurringExpense,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.finance.createRecurring(body, actor);
  }

  @Put('recurring-expenses/:id')
  @Roles('property_admin', 'group_admin')
  updateRecurring(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateRecurringExpenseSchema)) body: UpdateRecurringExpense,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.finance.updateRecurring(id, body, actor);
  }

  @Post('recurring-expenses/generate/:through')
  @Roles('property_admin', 'group_admin')
  generateRecurring(
    @Param('through') through: string,
    @Query('propertyId') propertyId: string,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.finance.generateRecurring(propertyId, through, actor);
  }

  @Get('budgets')
  @ScopedTask('accountant', 'finance.read', 'finance.expenses')
  @Roles('accountant', 'manager', 'property_admin', 'group_admin')
  budgets(
    @Query('propertyId') propertyId: string,
    @CurrentUser() actor: StaffUserData,
    @Query('outletId') outletId?: string,
  ) {
    return this.finance.listBudgets(propertyId, actor, outletId);
  }

  @Post('budgets')
  @Roles('property_admin', 'group_admin')
  createBudget(
    @Body(new ZodValidationPipe(CreateBudgetSchema)) body: CreateBudget,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.finance.createBudget(body, actor);
  }

  @Put('budgets/:id')
  @Roles('property_admin', 'group_admin')
  updateBudget(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateBudgetSchema)) body: UpdateBudget,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.finance.updateBudget(id, body, actor);
  }

  @Get('report')
  @ScopedTask('accountant', 'finance.read', 'finance.expenses')
  @Roles('accountant', 'manager', 'property_admin', 'group_admin')
  report(
    @Query(new ZodValidationPipe(ExpenseRangeSchema)) query: ExpenseRange,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.finance.report(query, actor);
  }

  @Get('business-days')
  @ScopedTask('accountant', 'finance.read', 'finance.expenses')
  @Roles('front_desk', 'waiter', 'accountant', 'manager', 'property_admin', 'group_admin')
  businessDays(
    @Query(new ZodValidationPipe(BusinessDayQuerySchema)) query: BusinessDayQuery,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.finance.listBusinessDays(query, actor);
  }

  @Post('business-days/open')
  @Roles('front_desk', 'accountant', 'manager', 'property_admin', 'group_admin')
  openDay(
    @Body(new ZodValidationPipe(OpenBusinessDaySchema)) body: OpenBusinessDay,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.finance.openBusinessDay(body, actor);
  }

  @Post('business-days/:id/movements')
  @Roles('front_desk', 'accountant', 'manager', 'property_admin', 'group_admin')
  addMovement(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(CreateCashMovementSchema)) body: CreateCashMovement,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.finance.addCashMovement(id, body, actor);
  }

  @Get('business-days/:id/close-preview')
  @Roles('front_desk', 'accountant', 'manager', 'property_admin', 'group_admin')
  closePreview(@Param('id') id: string, @CurrentUser() actor: StaffUserData) {
    return this.finance.businessDaySummary(id, actor);
  }

  @Post('business-days/:id/close')
  @Roles('accountant', 'manager', 'property_admin', 'group_admin')
  closeDay(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(CloseBusinessDaySchema)) body: CloseBusinessDay,
    @CurrentUser() actor: StaffUserData,
  ) {
    return this.finance.closeBusinessDay(id, body, actor);
  }
}
