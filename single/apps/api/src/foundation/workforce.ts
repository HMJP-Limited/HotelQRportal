import {
  payrollCoverage,
  payEligibility,
  verifyOpening,
  verifyProviderTotals,
  yearControls,
} from './payroll-controls.js';
import { checkNumber, publishNumber, expiryWatch, directoryChecks } from './directory-review.js';
import { leaveBalance, validateLeaveChange } from './leave-accounting.js';
import {
  blockedDuringPilot,
  blockedPayment,
  livePayrollEnabled,
  pilotNotice,
} from './payroll-pilot.js';
import { purchaseOrder, checkLimit, recoverPurchases } from './staff-purchases.js';
import * as review364 from './review364.js';
import * as rollout344 from './operations344.js';
import * as rollout from './operations334.js';
import * as ops from './operations324.js';
import { posAttendance } from './workforce-planning.js';
import { personnelReview, specialistRisks } from './workforce-readiness.js';
import { trialSettlement } from './workforce-audit.js';
import { compensationExposure, budgets } from './workforce-audit.js';
import { assuranceCalendar } from './workforce-audit.js';
import { ledgerProof } from './workforce-audit.js';
import { parallelProof } from './workforce-audit.js';
import { kioskAudit } from './workforce-audit.js';
import { gradePlan } from './workforce-audit.js';
import { trainingPack } from './workforce-audit.js';
import { recoveryAssurance } from './workforce-audit.js';
import { dispatchScenarios } from './workforce-audit.js';
import { dispatchPriority } from './workforce-audit.js';
import { filingVersions } from './workforce-audit.js';
import { journalPreview } from './workforce-audit.js';
import { trialDelta } from './workforce-audit.js';
import { collisions } from './workforce-audit.js';
import { renewals } from './workforce-audit.js';
import { migrationBatch } from './workforce-audit.js';
import { readiness as operationalReadiness } from './workforce-audit.js';
import { recoveryDrill } from './workforce-audit.js';
import { recoveryAction } from './workforce-audit.js';
import { pensionChecks } from './workforce-audit.js';
import { costs } from './workforce-audit.js';
import { coverage as timeCoverage } from './workforce-audit.js';
import { verifyLines } from './workforce-audit.js';
import { rates } from './workforce-audit.js';
import { linkExceptions } from './workforce-audit.js';
import {
  clockChecks,
  contractChecks,
  transferChecks,
  parallelChecks,
  filingChecks,
  independentChecks,
} from './workforce-validation.js';
import { certification } from './workforce-commissioning.js';
import { assurance } from './workforce-commissioning.js';
import { packets } from './workforce-commissioning.js';
import { rewards } from './workforce-commissioning.js';
import { variances } from './workforce-commissioning.js';
import { integrity } from './workforce-commissioning.js';
import { onboarding } from './workforce-commissioning.js';
import { commissioning } from './workforce-commissioning.js';
import { sandbox, attendanceLab } from './rehearsal.js';
import { journalControl } from './workforce-readiness.js';
import { acceptance } from './workforce-launch.js';
import { controlExceptions } from './workforce-launch.js';
import { ledgerBridge } from './workforce-launch.js';
import { departmentScores, departmentMetrics } from './workforce-launch.js';
import { myAgenda } from './workforce-launch.js';
import { comparePeriod } from './workforce-launch.js';
import { shiftLoad } from './workforce-launch.js';
import { personnelHistory } from './workforce-launch.js';
import { launchSteps } from './workforce-launch.js';
import { monthlyReadiness } from './workforce-operations.js';
import { payAnomalies } from './workforce-operations.js';
import { filingActions } from './workforce-operations.js';
import { departmentBudget } from './workforce-operations.js';
import { teamProductivity } from './workforce-operations.js';
import { myChanges } from './workforce-operations.js';
import { parallelLedger } from './workforce-operations.js';
import { forecastDemand } from './workforce-operations.js';
import { induction } from './workforce-operations.js';
import { riskReview } from './workforce-controls.js';
import { costBook } from './workforce-controls.js';
import { followUp } from './workforce-controls.js';
import { earnings } from './workforce-controls.js';
import { payBridge } from './workforce-controls.js';
import { timeQueue } from './workforce-controls.js';
import { coverage } from './workforce-controls.js';
import { fileReview } from './workforce-controls.js';
import { filingControl, filingReconciliation } from './compliance.js';
import { outletPool } from './commission.js';
import { cycleRegister } from './period-pay.js';
import { attendanceReview } from './workforce-planning.js';
import { allocate, exceptions, staffingPlan } from './workforce-planning.js';
import { quote } from './treasury-rehearsal.js';
import { commission } from './commission.js';
import { calculateCycle } from './period-pay.js';
import { stationKey, checkProof } from './station-proof.js';
import { centre, workforceTrends, labourVariance } from './centre.js';
import { insights } from './insights.js';
import { operations } from './hospitality.js';
import { rehearsal, outcomes } from './treasury-rehearsal.js';
import { changes, estimate } from './payroll-lab.js';
import { randomInt } from 'node:crypto';
import QRCode from 'qrcode';
import { propose } from './rota.js';
import { directory, personnelPDF, cardSheet, letterPDF as staffLetterPDF } from './personnel.js';
import { executive } from '../auth/business-policy.js';
import { comparison, mapping, providerFile, obligations } from './compliance.js';
import { csv } from './annual.js';
import { pensionDraft, filingPack, annualStatement, register, schedule } from './annual.js';
import { setup, type Sheet } from './workforce-board.js';
import { balance, credentials, type Instruction } from './pay-gateways.js';
import { posting } from './pay-dispatch.js';
import { trainingStatus } from './guides.js';
import { createHash } from 'node:crypto';
import {
  checkSettlement,
  position,
  closeReport,
  outcome,
  settlementKinds,
} from './payroll-settlement.js';
import { exchangeDuties, duties, rosterReport, rotaCheck, rosterKinds } from './rota.js';
import { career, letterPDF, revokeAtExit } from './lifecycle.js';
import { payrollCsv, accumulate, cleanScan, privateSlip } from './people-output.js';
import {
  members,
  permit,
  requireThat,
  amount,
  dayOffset,
  type Tx,
  type Data,
  type Input,
} from './model.js';
import { forms, descriptor, validate } from './workforce-forms.js';
import { parseTable, repayments, money, interval, payslip, type Entry } from './pay-engine.js';
import type { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
const digest = (file: Buffer) => createHash('sha256').update(file).digest('hex');
type Snapshot = { declaration?: string; employee: string; number: string; details: Data };
type RecordRow = Entry & {
  author: string;
  reason: string;
  decision: string | null;
  reviewer: string | null;
  comment?: string;
  lines?: Snapshot[];
  created: Date;
};
type Stored = Omit<RecordRow, 'fields' | 'reason'> & { sealed: string; reason: string | null };
const gates: Data = {
  DutyPreference: 'timekeeping',
  CloseTrial: 'preview',
  ParallelLedger: 'preview',
  LedgerCheck: 'preview',
  PayMapping: 'preview',
  ParallelSignoff: 'preview',
  CostCentre: 'preview',
  Recurring: 'preview',
  StopRecurring: 'preview',
  WorkRate: 'preview',
  PayReview: 'preview',
  Availability: 'timekeeping',
  RestRule: 'timekeeping',
  PublishDuty: 'timekeeping',
  ClockRule: 'timekeeping',
  ...Object.fromEntries(rosterKinds.map((k) => [k, 'timekeeping'])),
  Vacancy: 'recruitment',
  Selection: 'recruitment',
  Letter: 'recruitment',
  CandidateStage: 'recruitment',
  StaffLetter: 'recruitment',
  CaseAction: 'cases',
  Milestone: 'training',
  Applicant: 'recruitment',
  InterviewRating: 'recruitment',
  Development: 'training',
  Incident: 'cases',
  AttendanceCase: 'timekeeping',
  Time: 'timekeeping',
  Leave: 'leave',
  Balance: 'leave',
  Accrual: 'leave',
  CancelLeave: 'leave',
  Adjustment: 'benefits',
  PurchaseLimit: 'benefits',
  StaffPurchase: 'benefits',
  Pool: 'servicePool',
  TeamPool: 'servicePool',
  HireLink: 'recruitment',
  GoalCheck: 'training',
  Points: 'servicePool',
  Schedule: 'benefits',
  Loan: 'benefits',
  Custody: 'benefits',
  Fitness: 'benefits',
  Succession: 'training',
  Signature: 'recruitment',
  Benefit: 'benefits',
  BenefitValue: 'benefits',
  YearOpening: 'preview',
  YearCheck: 'preview',
  RecoveryLimit: 'preview',
  WelfareAward: 'benefits',
  StaffAppraisal: 'training',
  Overtime: 'timekeeping',
};
function preview(rows: RecordRow[], period: string) {
  const lines: Snapshot[] = [];
  for (const e of rows.filter((t) => t.kind === 'Employee')) {
    const status = payEligibility(
      rows.filter((t) => t.fields.employee === e.id),
      e,
      period,
    );
    requireThat(
      status !== 'Missing employment terms',
      'Missing employment terms for ' + e.fields.number,
    );
    if (status !== 'Eligible') continue;
    lines.push({
      declaration: rows.find(
        (r) =>
          r.kind === 'Declaration' &&
          r.fields.employee === e.id &&
          r.fields.year === period.slice(0, 4),
      )?.id,
      employee: e.id,
      number: e.fields.number,
      details: payslip(rows, e.id, period),
    });
  }
  requireThat(lines.length, 'No eligible employees');
  for (const pool of rows.filter((x) => x.kind === 'TeamPool' && x.fields.period === period)) {
    const awards = (pool as RecordRow).lines ?? [];
    requireThat(
      awards.length && awards.every((a) => lines.some((l) => l.employee === a.employee)),
      'Incentive recipient missing from payroll',
    );
  }
  for (const pool of rows.filter((x) => x.kind === 'Pool' && x.fields.period === period)) {
    const credits = rows.filter(
      (x) =>
        x.kind === 'Points' &&
        x.fields.poolId === pool.id &&
        lines.some((l) => l.employee === x.fields.employee),
    );
    requireThat(
      credits.reduce((n, x) => n + amount(x.fields.points), 0) === amount(pool.fields.points),
      'Unallocated service points',
    );
  }
  return lines.sort((a, b) => a.number.localeCompare(b.number));
}
export function reconcile(lines: Snapshot[], csv: string) {
  requireThat(
    lines.length &&
      lines.every((l) => l.number?.trim()) &&
      new Set(lines.map((x) => x.number)).size === lines.length,
    'Check duplicate or missing employee numbers',
  );
  requireThat(
    !csv.trim().startsWith('CONTROL,'),
    'Compare each employee. Aggregate totals cannot authorise reconciliation.',
  );
  const expected = new Map(lines.map((x) => [x.number, x.details]));
  for (const row of csv.trim().split(/\r?\n/)) {
    const [number, ...values] = row.split(',').map((x) => x.trim());
    const d = expected.get(number);
    requireThat(
      d &&
        values.length === 4 &&
        ['gross', 'deductions', 'net', 'employerCost'].every(
          (k, i) => amount(values[i]) === amount(d[k]),
        ),
      'Missing, duplicate or different employee totals',
    );
    expected.delete(number);
  }
  requireThat(!expected.size, 'Incomplete provider file');
}
export async function workforce(
  tx: Tx,
  p: string,
  user: StaffUserData,
  crypto: PhoneEncryptionService,
  input?: Input & { scan?: string },
) {
  const who = user.id;
  permit(
    user.familyId &&
      !user.mcpGrantId &&
      !user.lockedStation &&
      user.roles.some((r) => r.propertyId === p),
  );
  const [hotel] = await tx.$queryRaw<
    { today: string; now: string; currency: string; tz: string }[]
  >`select "timeZone" as tz,(now() at time zone "timeZone")::date::text today,to_char(now() at time zone "timeZone",'YYYY-MM-DD"T"HH24:MI') as now,"baseCurrency" currency from properties where id=${p} and status='active'`;
  const testUsers = await tx.user.findMany({
    where: { isTestAccount: true, roleAssignments: { some: { propertyId: p } } },
    select: { id: true },
  });
  const staff = (await members(tx, p)).filter((x) => !testUsers.some((u) => u.id === x.id)),
    mine = staff.filter((x) => x.id === who);
  permit(hotel && mine.length);
  const has = (role: string) => mine.some((x) => !x.outlet && x.role === role);
  const duty = (d: string) => mine.some((x) => !x.outlet && x.duty === d);
  const owner =
      has('group_admin') ||
      (has('director') &&
        user.roles.some((r) => r.role === 'property_admin' && r.propertyId === p && !r.outletId)),
    admin = owner || has('property_admin') || has('hotel_manager');
  const hr = (owner && has('director')) || duty('HR'),
    pay = (owner && has('director')) || duty('Payroll');
  const stored = await tx.$queryRaw<
    Stored[]
  >`select id,kind,author,sealed,decision,reason,reviewer,created,decided from workforce_records where property_id=${p} order by decided desc nulls first,created desc`;
  const all: RecordRow[] = stored.map(({ sealed, reason, ...r }) => ({
    ...r,
    ...JSON.parse(crypto.decrypt(sealed)),
    comment: reason ? crypto.decrypt(reason) : undefined,
  }));
  const released = new Set(
    all
      .filter((x) => x.kind === 'ReleasePurchase' && x.decision === 'Approved')
      .map((x) => x.fields.referenceId),
  );
  const cancelled = new Set(
    all
      .filter((r) => r.kind === 'CancelLeave' && r.decision === 'Approved')
      .map((r) => r.fields.leaveId),
  );
  const rows = all.filter(
    (x) => x.decision === 'Approved' && !released.has(x.id) && !cancelled.has(x.id),
  );
  const grant = (d: string) =>
    ops.specialist(
      rows,
      mine.filter((m) => !m.outlet).map((m) => m.assignment),
      d,
      hotel.today,
    );
  const fullAccess = owner && executive(user, p);
  const review = fullAccess || (grant('review') && !pay),
    treasury = fullAccess || (grant('treasury') && !pay && !review);
  const profileKey = (gateway: string) =>
    rows.find((x) => x.kind === 'Merchant' && x.fields.gateway === gateway)?.fields.vault ??
    'primary';
  const certified = (gateway: string) =>
    (rows.find(
      (x) =>
        x.kind === 'GatewayTest' &&
        x.fields.gateway === gateway &&
        x.fields.vault === profileKey(gateway),
    )?.fields.verifiedThrough ?? '') >= hotel.today;
  const provider = rows.find((r) => r.kind === 'FileProvider')?.fields;
  const employees = rows.filter((x) => x.kind === 'Employee');
  const profile = (id: string) =>
    rows.find((x) => x.kind === 'Profile' && x.fields.employee === id) ??
    employees.find((x) => x.id === id);
  const me = employees.find((x) => x.fields.login === who);
  const team = employees.filter((x) => profile(x.id)?.fields.supervisor === who);
  const leads = team.length > 0;
  const scoped: Record<string, string> = {
    CandidateStage: 'recruitmentDesk',
    WelfareAward: 'welfareDesk',
  };
  const creditRole = (role: string, site?: string) =>
    mine.some(
      (r) =>
        r.role === role &&
        (!r.outlet ||
          (!['group_admin', 'director'].includes(role) && (!site || r.outlet === site))) &&
        user.roles.some(
          (u) => u.propertyId === p && u.role === role && (u.outletId ?? null) === r.outlet,
        ),
    );
  const directCredit = creditRole('group_admin');
  const creditDirector = creditRole('director');
  const managesCredit = (outlet?: string) =>
    ['group_admin', 'director', 'property_admin', 'hotel_manager', 'accountant', 'manager'].some(
      (r) => creditRole(r, outlet),
    );
  const creditKind = (k: string) =>
    ['PurchaseLimit', 'StaffPurchase', 'ReleasePurchase'].includes(k);
  const eligibleBuyer = (e: RecordRow) =>
    !!e.fields.login &&
    staff.some((s) => s.id === e.fields.login) &&
    rows.some(
      (x) => x.kind === 'PurchaseLimit' && x.fields.employee === e.id && amount(x.fields.value) > 0,
    );
  const rights: Record<string, boolean> = {
    creditManager: managesCredit(),
    admin,
    hr,
    pay,
    time: hr || leads,
    review,
    treasury,
    self: !has('director'),
  };
  const policy = rows
    .filter((x) => x.kind === 'Policy' && x.fields.start <= hotel.today)
    .sort((a, b) => b.fields.start.localeCompare(a.fields.start))[0]?.fields;
  const exchange = rows.find((r) => r.kind === 'ExchangePolicy')?.fields;
  const tools = rows.find((r) => r.kind === 'Tools')?.fields;
  const settlementPolicy = rows.find((x) => x.kind === 'SettlementPolicy')?.fields;
  const desk = settlementPolicy?.settlementDesk === 'Enabled' && (review || treasury);
  const certificate =
    desk && review && settlementPolicy?.certificates === 'Enabled' && tools?.exports === 'Enabled';
  const reconciled = rows.filter(
    (x) =>
      x.kind === 'Run' &&
      x.lines &&
      rows.some((t) => t.kind === 'Reconcile' && t.fields.run === x.id),
  );
  const clockAllowed =
    !!me && rights.self && tools?.clock === 'Enabled' && policy?.timekeeping === 'Enabled';
  const [punch] = me
    ? await tx.$queryRaw<
        { sealed: string }[]
      >`select sealed from workforce_clock where property_id=${p} and employee=${me.id}`
    : [];
  const current: Data | undefined = punch ? JSON.parse(crypto.decrypt(punch.sealed)) : undefined;
  const enabled = (feature: string) =>
    !feature ||
    rows.find((r) => r.kind === 'ModuleSwitch' && r.fields.featureName === feature)?.fields
      .activation !== 'Paused';
  const modules: Data = {
    CoveragePlan: 'Roster planner',
    DirectoryNumber: 'Personnel files',
    StaffExclusion: 'Personnel files',
    PersonnelCase: 'Personnel files',
    StaffInvite: 'Personnel files',
    Starter: 'Personnel files',
    StationKey: 'Station',
    KioskEvent: 'Station',
    SalesBonus: 'Hospitality',
    TeamPool: 'Hospitality',
    DepartmentResult: 'Hospitality',
    LabourPlan: 'Executive intelligence',
    LedgerCheck: 'Executive intelligence',
    PayMapping: 'Executive intelligence',
    InterviewRating: 'Personnel files',
    ReturnReview: 'Personnel files',
    CloseTrial: 'Executive intelligence',
    CostCentre: 'Executive intelligence',
    RestRule: 'Roster planner',
    DutyPreference: 'Roster planner',
    Personnel: 'Personnel files',
    FileReview: 'Personnel files',
    CandidateStage: 'Personnel files',
    StaffLetter: 'Personnel files',
    BadgeStyle: 'Personnel files',
    HireLink: 'Personnel files',
    JoinCheck: 'Personnel files',
    LetterDesign: 'Personnel files',
    ExitStep: 'Personnel files',
    ContactRecord: 'Personnel files',
    LifeEvent: 'Personnel files',
    Revalidation: 'Personnel files',
    QualificationRecord: 'Personnel files',
    ProbationReview: 'Personnel files',
    SharePage: 'My workspace',
    Rehearsal: 'Treasury rehearsal',
    HotelOutput: 'Hospitality',
    HotelKPI: 'Hospitality',
    TeamAward: 'Hospitality',
    LossCase: 'Hospitality',
    ServiceLog: 'Hospitality',
  };
  const allowed = (k: string) =>
    (livePayrollEnabled() || !blockedDuringPilot.includes(k)) &&
    (k !== 'Starter' ||
      (!me &&
        enabled('My workspace') &&
        rows.some(
          (r) =>
            r.kind === 'StaffInvite' &&
            r.fields.login === who &&
            r.fields.verifiedThrough >= hotel.today &&
            !all.some(
              (a) =>
                a.kind === 'Starter' && a.decision !== 'Declined' && a.fields.inviteId === r.id,
            ),
        ))) &&
    (k !== 'StaffPurchase' || (policy?.preview === 'Enabled' && employees.some(eligibleBuyer))) &&
    (k !== 'MyContacts' || (!!me && enabled('Personnel files'))) &&
    (!['OpeningTrial', 'BenefitValue'].includes(k) || policy?.preview === 'Enabled') &&
    (k !== 'PayInquiry' || (desk && review)) &&
    enabled(modules[k]) &&
    Object.hasOwn(forms, k) &&
    (rights[forms[k].duty] || (!!scoped[k] && grant(scoped[k]))) &&
    (!settlementKinds.includes(k) || desk) &&
    (k !== 'KioskEvent' || (clockAllowed && enabled('Station'))) &&
    (k !== 'Rehearsal' || desk) &&
    (k !== 'ApplyLeave' || (!!me && policy?.leave === 'Enabled')) &&
    (k !== 'Supplement' || (tools?.offCycle === 'Enabled' && policy?.preview === 'Enabled')) &&
    (!['Document', 'FilingImage'].includes(k) || tools?.documents === 'Enabled') &&
    (k !== 'Correction' || tools?.corrections === 'Enabled') &&
    (!gates[k] || policy?.[gates[k]] === 'Enabled') &&
    (!['Exchange', 'Receipt'].includes(k) ||
      (desk && exchange?.exchange === 'Enabled' && tools?.exports === 'Enabled')) &&
    (!['Merchant', 'Grant'].includes(k) || owner);
  const teamScope = (v: Data) => hr || team.some((x) => x.id === v.employee);
  const canSee = (r: RecordRow) => {
    const k = r.kind;
    if (creditKind(k))
      return (
        creditDirector ||
        directCredit ||
        pay ||
        r.author === who ||
        (!!me && me.id === r.fields.employee)
      );
    if (fullAccess) return true;
    if (k === 'PayInquiry') return review && desk;
    if (k === 'FilingStage' || k === 'FilingLayout') return pay || review;
    if (['YearOpening', 'YearCheck', 'RecoveryLimit', 'BenefitValue', 'OpeningTrial'].includes(k))
      return pay || review;
    if (k === 'VarianceSignoff') return pay || review;
    if (k === 'Rehearsal') return review || treasury;
    if (settlementKinds.includes(k)) return review || (treasury && k !== 'PayrollClose');
    if (['Exchange', 'Receipt'].includes(k)) return review || treasury;
    if (k === 'Departure') return hr || admin;
    if (k === 'Tools') return admin;
    if (k === 'Document') return hr;
    if (k === 'KioskEvent') return hr || r.author === who;
    if (k === 'Starter') return hr || r.author === who;
    if (k === 'StaffInvite') return hr;
    if (k === 'MyContacts' || k === 'Request') return hr || r.author === who;
    if (['Time', 'Leave', 'Duty', 'Cover'].includes(k))
      return teamScope(r.fields) || (!!me && me.id === r.fields.employee);
    if (k === 'Policy' || k === 'Grade' || k === 'Calendar') return admin || hr || pay || review;
    if (
      [
        'LabourPlan',
        'LedgerCheck',
        'PayMapping',
        'CloseTrial',
        'ParallelLedger',
        'CostCentre',
        'TeamPool',
        'CyclePay',
        'CycleReceipt',
        'ExitEstimate',
        'ExitSignoff',
        'SalesBonus',
      ].includes(k)
    )
      return pay || review;
    if (k === 'Run' || k === 'Supplement') return pay || review;
    if (
      [
        'Liquidity',
        'WalletProof',
        'ExtraTransfer',
        'ReplaceTransfer',
        'TransferFees',
        'TransferCase',
      ].includes(k)
    )
      return treasury || review;
    if (['PortalReceipt', 'ParallelCheck'].includes(k)) return pay || review;
    if (k === 'Reconcile') return review;
    if (k === 'Payment') return review || treasury;
    if (['Destination', 'Disburse', 'Bank'].includes(k)) return review || treasury;
    if (
      k === 'Employee' ||
      k === 'Profile' ||
      k === 'Contract' ||
      k === 'Accrual' ||
      k === 'CancelLeave' ||
      k === 'Balance' ||
      k === 'Development'
    )
      return hr || (!!me && (me.id === r.fields.employee || r.id === me.id));
    return rights[forms[k].duty] || (!!scoped[k] && grant(scoped[k]));
  };
  const canReview = (r: RecordRow) => {
    if (r.decision || !canSee(r)) return false;
    // No actor can review their own workforce submission, even with step-up proof.
    if (r.author === who) return false;
    if (r.fields.login === who || mine.some((a) => a.assignment === r.fields.assignment))
      return false;
    if (me) {
      const affectedRun = r.fields.run
        ? rows.find((t) => t.kind === 'Run' && t.id === r.fields.run)
        : undefined;
      if (
        r.fields.employee === me.id ||
        r.lines?.some((l) => l.employee === me.id) ||
        affectedRun?.lines?.some((l) => l.employee === me.id)
      )
        return false;
    }
    if (r.kind === 'Reconcile' && rows.find((x) => x.id === r.fields.run)?.author === who)
      return false;
    if (creditKind(r.kind))
      return creditDirector && r.author !== who && (!me || r.fields.employee !== me.id);
    if (fullAccess) return true;
    const v = r.fields;
    if (
      [
        'LabourPlan',
        'LedgerCheck',
        'PayMapping',
        'CloseTrial',
        'ParallelLedger',
        'CostCentre',
        'TeamPool',
        'CyclePay',
        'CycleReceipt',
        'ExitEstimate',
        'ExitSignoff',
        'SalesBonus',
      ].includes(r.kind)
    )
      return review;
    if (r.kind === 'FilingStage' || r.kind === 'FilingLayout') return review;
    if (
      ['YearOpening', 'YearCheck', 'RecoveryLimit', 'BenefitValue', 'OpeningTrial'].includes(r.kind)
    )
      return review && !pay;
    if (r.kind === 'VarianceSignoff') return review && !pay;
    if (r.kind === 'Rehearsal') return review;
    if (settlementKinds.includes(r.kind)) return review && !treasury;
    if (['Exchange', 'Receipt'].includes(r.kind)) return review && !treasury;
    if (r.kind === 'Departure') return admin;
    if (r.kind === 'KioskEvent') return hr;
    if (r.kind === 'Starter') return hr;
    if (r.kind === 'MyContacts' || r.kind === 'Request') return hr;
    if (
      [
        'Liquidity',
        'WalletProof',
        'ExtraTransfer',
        'ReplaceTransfer',
        'TransferFees',
        'TransferCase',
      ].includes(r.kind)
    )
      return review;
    if (['PortalReceipt', 'ParallelCheck'].includes(r.kind)) return review && !pay;
    if (r.kind === 'Grant') return admin;
    if (r.kind === 'Run' || r.kind === 'Supplement') return review && !pay;
    if (r.kind === 'Reconcile') return review && rows.find((x) => x.id === v.run)?.author !== who;
    if (['Destination', 'Disburse', 'Payment', 'Bank'].includes(r.kind)) return review && !treasury;
    if (r.kind === 'Time' || r.kind === 'Leave') return teamScope(v);
    return rights[forms[r.kind].duty];
  };
  const audit = async (action: string) =>
    tx.$executeRaw`insert into workforce_access(property_id,actor,action) values(${p},${who},${action})`;
  if (input?.kind === 'StaffLetterPDF') {
    const letter = rows.find((x) => x.id === input!.fields.id && x.kind === 'StaffLetter');
    const person = employees.find((x) => x.id === letter?.fields.employee);
    permit(hr && tools?.documents === 'Enabled' && enabled('Personnel files') && letter && person);
    await audit('Letter ' + letter.id);
    return { content: await staffLetterPDF(person, letter, letter.lines?.[0]?.details) };
  }
  if (input?.kind === 'CardSheet') {
    permit(hr && enabled('Personnel files') && tools?.documents === 'Enabled');
    const ids = input.fields.id.split(',');
    const selected = employees.filter(
      (e) =>
        ids.includes(e.id) &&
        !rows.some(
          (x) => x.kind === 'Exit' && x.fields.employee === e.id && x.fields.day < hotel.today,
        ),
    );
    requireThat(
      selected.length > 0 && selected.length === ids.length && ids.length <= 24,
      'Select up to 24 active employees',
    );
    await audit('Staff cards ' + selected.length);
    return {
      content: await cardSheet(selected, rows, async (id) => {
        const [photo] = await tx.$queryRaw<
          { sealed: string }[]
        >`select sealed from workforce_scans where property_id=${p} and record_id=${id}`;
        return photo ? crypto.decrypt(photo.sealed) : undefined;
      }),
    };
  }
  if (input && ['PersonnelPDF', 'StaffCard'].includes(input.kind)) {
    const employee = employees.find((x) => x.id === input!.fields.id);
    permit(enabled('Personnel files') && hr && employee && tools?.documents === 'Enabled');
    const history = rows.filter(
      (x) =>
        x.fields.employee === employee.id &&
        [
          'Profile',
          'Personnel',
          'ContactRecord',
          'LifeEvent',
          'Revalidation',
          'QualificationRecord',
          'FileReview',
          'ProbationReview',
          'Contract',
          'Assignment',
          'Induction',
          'Development',
          'Document',
          'Exit',
        ].includes(x.kind),
    );
    const photo = history.find(
      (x) => x.kind === 'Document' && x.fields.documentType === 'Staff photograph',
    );
    const [image] =
      photo && input.kind === 'StaffCard'
        ? await tx.$queryRaw<
            { sealed: string }[]
          >`select sealed from workforce_scans where property_id=${p} and record_id=${photo.id}`
        : [];
    await audit(input.kind + ' ' + employee.id);
    return {
      content: await personnelPDF(
        employee,
        input.kind === 'StaffCard'
          ? [...history, ...rows.filter((x) => x.kind === 'BadgeStyle')]
          : history,
        input.kind === 'StaffCard',
        image ? crypto.decrypt(image.sealed) : undefined,
      ),
    };
  }
  const personal = () =>
    accumulate(
      me && policy?.statements === 'Enabled'
        ? rows
            .filter(
              (r) =>
                r.kind === 'Run' &&
                rows.some((t) => t.kind === 'Reconcile' && t.fields.run === r.id),
            )
            .flatMap(
              (r) =>
                r.lines
                  ?.filter((x) => x.employee === me.id)
                  .map((x) => ({ period: r.fields.period, number: x.number, ...x.details })) ?? [],
            )
        : [],
    );

  const controlNames = descriptor('control').options!;
  const controlGaps = controlNames.filter(
    (c) =>
      (rows.find((x) => x.kind === 'Assurance' && x.fields.control === c)?.fields.verifiedThrough ??
        '') < hotel.today,
  );
  const closedMonths = reconciled.filter(
    (r) =>
      rows.some((x) => x.kind === 'PayrollClose' && x.fields.run === r.id) &&
      position(r, rows).ready,
  );
  const closedPeriods = new Set(closedMonths.map((r) => r.fields.period));
  const consecutive = [...closedPeriods].some((period) =>
    closedPeriods.has(dayOffset(period + '-01', -1).slice(0, 7)),
  );
  const alerts: Data[] = [];
  if (admin) alerts.push(...specialistRisks(rows, staff));
  if (admin || review) {
    for (const device of new Set(
      rows.filter((x) => x.kind === 'ClockDevice').map((x) => x.fields.deviceCode),
    )) {
      const latest = rows.find((x) => x.kind === 'ClockDevice' && x.fields.deviceCode === device)!;
      alerts.push({
        check: 'Clock ' + device,
        status:
          latest.fields.activation +
          ' · ' +
          all.filter((x) => x.author === 'clock/' + device && !x.decision).length +
          ' intervals awaiting review',
      });
    }
    alerts.push({
      check: 'Statutory filing',
      status:
        'Manual submission required. Verify identifiers, supplements and evidence before filing.',
    });
    for (const c of controlGaps) alerts.push({ check: c, status: 'Missing or expired' });
    alerts.push({
      check: 'Independently closed months',
      status: consecutive
        ? 'Two consecutive cycles closed'
        : 'Two consecutive closed months required',
    });
    for (const r of rows) {
      const v = r.fields;
      if (
        r.kind === 'Calendar' &&
        v.deadline <= dayOffset(hotel.today, 30) &&
        !rows.some((x) => x.kind === 'Filing' && x.fields.calendar === r.id)
      )
        alerts.push({ check: v.scheme + ' · ' + v.owner, status: 'Evidence due ' + v.deadline });
      if (r.kind === 'Payment' && outcome(r, rows) === 'Unknown')
        alerts.push({
          check: 'Payment under investigation',
          status: 'Do not retry · ' + r.created.toISOString().slice(0, 10),
        });
      if (
        r.kind === 'Bank' &&
        rows.find((x) => x.kind === 'Bank' && x.fields.employee === v.employee) === r
      ) {
        if (v.verifiedThrough < hotel.today)
          alerts.push({ check: 'Bank verification', status: 'Expired ' + v.verifiedThrough });
        if (
          rows.some(
            (x) =>
              x.kind === 'Bank' &&
              x.fields.employee !== v.employee &&
              x.fields.bank === v.bank &&
              x.fields.lastFour === v.lastFour &&
              rows.find((y) => y.kind === 'Bank' && y.fields.employee === x.fields.employee) === x,
          )
        )
          alerts.push({
            check: 'Shared bank suffix',
            status: 'Verify account ownership independently',
          });
      }
    }
    const ordered = [...reconciled].sort((a, b) => a.fields.period.localeCompare(b.fields.period));
    ordered.forEach((r, i) => {
      const previous = ordered[i - 1];
      if (!previous) return;
      for (const l of r.lines!) {
        const prior = previous.lines!.find((x) => x.employee === l.employee);
        if (prior && Math.abs(+l.details.net - +prior.details.net) > +prior.details.net * 0.25)
          alerts.push({
            check: 'Net change over 25% · ' + r.fields.period,
            status: review ? l.number : 'Review with payroll',
          });
      }
    });
  }

  const fileFor = (v: Data) => {
    const run = reconciled.find((x) => x.id === v.run);
    requireThat(
      exchange?.exchange === 'Enabled' && desk && tools?.exports === 'Enabled' && run?.lines,
      'Check approved processor, exports, access and reconciliation',
    );
    const period = run.fields.period;
    const partner =
      exchange[
        v.channel === 'Statutory' ? 'authorityPartner' : v.channel.toLowerCase() + 'Partner'
      ];
    const lines = [...run.lines].sort((a, b) => a.number.localeCompare(b.number));
    let data: string;
    if (v.channel === 'Bank') {
      requireThat(
        !rows.some((x) => x.kind === 'PayrollClose' && x.fields.run === run.id),
        'Month closed',
      );
      const unpaid = lines.filter(
        (l) =>
          +l.details.net > 0 &&
          !all.some(
            (x) =>
              x.kind === 'Payment' &&
              x.fields.run === run.id &&
              x.fields.employee === l.employee &&
              x.decision !== 'Declined' &&
              (!x.decision || outcome(x, rows) !== 'Rejected'),
          ),
      );
      requireThat(unpaid.length, 'No unpaid staff');
      data =
        'Month,Employee,Verified suffix,Net NGN\r\n' +
        unpaid
          .map((l) => {
            const b = rows.find(
              (x) => x.kind === 'Bank' && x.fields.employee === l.employee,
            )?.fields;
            requireThat(b && b.verifiedThrough >= hotel.today, 'Renew bank verification');
            return [period, l.number, 'ending ' + b.lastFour, l.details.net].join(',');
          })
          .join('\r\n') +
        '\r\n';
    } else {
      data = Buffer.from(
        payrollCsv(v.channel === 'Ledger' ? 'Journal' : 'Liabilities', period, lines),
        'base64',
      ).toString();
      if (v.channel === 'Ledger') {
        const codes = exchange.accounts.split(',');
        data =
          data
            .trimEnd()
            .split('\r\n')
            .map((line, i) => line + ',' + (i ? codes[i - 1] : 'GL code'))
            .join('\r\n') + '\r\n';
      }
    }
    return Buffer.from(
      data
        .trimEnd()
        .split('\r\n')
        .map((line, i) => line + ',' + (i ? partner + ',' + v.reference : 'Processor,Batch'))
        .join('\r\n') + '\r\n',
    );
  };
  if (input?.kind === 'BatchCSV') {
    const batch = rows.find((x) => x.id === input!.fields.id && x.kind === 'Exchange');
    permit(
      batch &&
        !rows.some((x) => x.kind === 'Receipt' && x.fields.batchRef === batch.fields.reference),
    );
    requireThat(livePayrollEnabled() || batch.fields.channel !== 'Bank', pilotNotice);
    const file = fileFor(batch.fields);
    requireThat(digest(file) === batch.fields.digest, 'Batch changed. Recheck before use');
    await audit('Export batch ' + batch.id);
    return { content: file.toString('base64') };
  }
  if (input?.kind === 'LetterPDF') {
    permit(hr);
    const letter = rows.find((x) => x.kind === 'Letter' && x.id === input!.fields.id);
    permit(letter);
    const job = rows.find((x) => x.kind === 'Vacancy' && x.fields.code === letter.fields.vacancy);
    permit(job && policy);
    await audit('Employment letter ' + letter.id);
    return { content: await letterPDF(letter.fields, job.fields, policy.employer) };
  }
  if (input?.kind === 'CloseReport') {
    permit(certificate);
    const run = reconciled.find((x) => x.id === input!.fields.id);
    const close = rows.find((x) => x.kind === 'PayrollClose' && x.fields.run === run?.id);
    requireThat(run && close, 'Choose a closed monthly preview');
    const board = position(run, rows);
    requireThat(board.ready, 'Check settlement evidence');
    await audit('Download settlement certificate ' + close.id);
    return { content: await closeReport(board, close, policy?.employer ?? '') };
  }
  if (input?.kind === 'TaxStatement') {
    permit(me && rights.self && policy?.statements === 'Enabled');
    const period = input.fields.period;
    requireThat(
      reconciled.some(
        (r) => r.fields.period === period && r.lines?.some((l) => l.employee === me.id),
      ),
      'Unknown period',
    );
    const monthly = reconciled.map((x) => ({
      ...x,
      lines: x.lines?.filter((l) => l.employee === me.id),
    }));
    await audit('Annual employee statement ' + period);
    return {
      content: await annualStatement(register(monthly, rows, period), period, policy.employer),
    };
  }
  if (input?.kind === 'Slip') {
    const slip = personal().find((x) => x.period === input!.fields.period);
    permit(slip && rights.self);
    await audit('Private statement ' + slip.period);
    const closed = reconciled.some(
      (r) =>
        r.fields.period === slip.period &&
        rows.some((c) => c.kind === 'PayrollClose' && c.fields.run === r.id),
    );
    return {
      content: await privateSlip(
        slip,
        closed,
        reconciled.some(
          (r) =>
            r.fields.period === slip.period &&
            rows.some((c) => c.kind === 'Disburse' && c.fields.run === r.id),
        ),
      ),
    };
  }
  if (
    input &&
    [
      'ComplianceRegister',
      'PensionExchange',
      'PayrollVariance',
      'Journal',
      'Register',
      'Liabilities',
      'NHFSchedule',
      'HealthSchedule',
      'NSITFSchedule',
      'ITFSchedule',
      'SupplementRegister',
      'RemittanceEvidence',
      'PensionDraft',
      'FilingPack',
      'AnnualRegister',
      'PensionSchedule',
      'PAYESchedule',
    ].includes(input.kind)
  ) {
    permit((pay || review) && tools?.exports === 'Enabled');
    const run = rows.find((r) => r.id === input!.fields.id && r.kind === 'Run');
    requireThat(
      run?.lines && rows.some((x) => x.kind === 'Reconcile' && x.fields.run === run.id),
      'Reconcile the preview first',
    );
    if (input.kind === 'ComplianceRegister') {
      const tracker = obligations(rows, hotel.today);
      requireThat(tracker.length, 'Set up the compliance calendar first');
      await audit('Download obligations register ' + run.id);
      return { content: csv(Object.keys(tracker[0]), tracker) };
    }
    if (input.kind === 'PayrollVariance') {
      const baseline = rows.find((x) => x.kind === 'ParallelCheck' && x.fields.run === run.id);
      requireThat(baseline, 'Approve a parallel payroll check first');
      const delta = comparison(run.lines, baseline.fields.providerLines);
      await audit('Parallel check ' + baseline.id);
      return { content: csv(Object.keys(delta[0]), delta) };
    }
    if (input.kind === 'PensionExchange') {
      requireThat(provider, 'Choose a pension file route first');
      const content = providerFile(
        register(reconciled, rows, run.fields.period),
        run.fields.period,
        provider,
      );
      await audit(
        'Mandatory pension CSV ' +
          provider.provider +
          ' ' +
          run.id +
          ' ' +
          digest(Buffer.from(content, 'base64')),
      );
      return { content };
    }
    if (input.kind === 'PensionDraft') {
      const content = pensionDraft(
        register(reconciled, rows, run.fields.period),
        run.fields.period,
        rows,
      );
      await audit('PayPen mandatory draft ' + run.id);
      return { content };
    }
    if (input.kind === 'FilingPack') {
      await audit('Filing worksheets ' + run.id);
      return {
        content: await filingPack(
          register(reconciled, rows, run.fields.period),
          run.fields.period,
          policy?.employer || '',
        ),
      };
    }
    await audit('Export ' + input.kind + ' ' + run.id);
    if (
      [
        'NHFSchedule',
        'HealthSchedule',
        'NSITFSchedule',
        'ITFSchedule',
        'SupplementRegister',
        'RemittanceEvidence',
        'AnnualRegister',
        'PensionSchedule',
        'PAYESchedule',
      ].includes(input.kind)
    )
      return {
        content: schedule(
          input.kind,
          register(reconciled, rows, run.fields.period),
          run.fields.period,
          rows,
          input.fields.group,
        ),
      };
    return { content: payrollCsv(input.kind, run.fields.period, run.lines) };
  }
  if (input?.kind === 'GuideImage') {
    permit(
      admin &&
        all.some(
          (x) => x.kind === 'Guide' && x.id === input!.fields.id && x.decision !== 'Declined',
        ),
    );
    const [page] = await tx.$queryRaw<
      { sealed: string }[]
    >`select sealed from workforce_scans where property_id=${p} and record_id=${input.fields.id}`;
    permit(page);
    await audit('Review guide ' + input.fields.id);
    return { content: crypto.decrypt(page.sealed) };
  }
  if (input?.kind === 'Scan') {
    const doc = all.find(
      (x) => x.id === input!.fields.id && x.kind === 'Document' && x.decision !== 'Declined',
    );
    permit(hr && tools?.documents === 'Enabled' && doc);
    const [page] = await tx.$queryRaw<
      { sealed: string }[]
    >`select sealed from workforce_scans where property_id=${p} and record_id=${doc.id}`;
    requireThat(page, 'Missing attachment');
    await audit('Read scan ' + doc.id);
    return { content: crypto.decrypt(page.sealed) };
  }
  if (input?.kind === 'MissedPunch') {
    permit(me && current && current.reference === input.fields.reference);
    await tx.$executeRaw`delete from workforce_clock where property_id=${p} and employee=${me.id}`;
    input = {
      ...input,
      kind: 'Request',
      fields: {
        requestType: 'Hours correction',
        start: current.arrival.slice(0, 10),
        end: hotel.today,
        reference:
          current.reference + ' · ' + current.arrival + ' · ' + current.outlet.slice(0, 80),
      },
    };
  }
  const fromSelf = input?.kind === 'ApplyLeave';
  const dryRun = (v: Data) => {
    const run = reconciled.find((x) => x.id === v.run);
    requireThat(run?.lines, 'Reconcile payroll before testing');
    const ready = new Set(
      run.lines
        .filter((l) =>
          ['Bank', 'Destination'].every((kind) => {
            const proof = rows.find(
              (x) =>
                x.kind === kind &&
                x.fields.employee === l.employee &&
                (kind === 'Bank' || x.fields.gateway === v.gateway),
            );
            return proof && proof.fields.verifiedThrough >= hotel.today;
          }),
        )
        .map((l) => l.employee),
    );
    return rehearsal(v, run.lines, ready);
  };
  if (input?.kind === 'MyPage') {
    const link = rows.find((x) => x.kind === 'SharePage' && x.id === input!.fields.id);
    permit(
      enabled('My workspace') &&
        tools?.documents === 'Enabled' &&
        me &&
        rights.self &&
        link &&
        link.fields.employee === me.id &&
        link.fields.verifiedThrough >= hotel.today,
    );
    const [file] = await tx.$queryRaw<
      { sealed: string }[]
    >`select sealed from workforce_scans where property_id=${p} and record_id=${link.fields.scanId}`;
    requireThat(file, 'Document no longer available');
    await audit('Read my document ' + link.id);
    return { content: crypto.decrypt(file.sealed) };
  }
  if (input?.kind === 'FilingImageRead') {
    const doc = all.find(
      (x) => x.id === input!.fields.id && x.kind === 'FilingImage' && x.decision !== 'Declined',
    );
    permit(review && doc && tools?.documents === 'Enabled');
    const [file] = await tx.$queryRaw<
      { sealed: string }[]
    >`select sealed from workforce_scans where property_id=${p} and record_id=${doc.id}`;
    requireThat(file, 'Missing receipt');
    await audit('Read receipt ' + doc.id);
    return { content: crypto.decrypt(file.sealed) };
  }
  if (input?.kind === 'ClockLab') {
    permit(allowed('ClockModel'));
    await audit('Synthetic device checks');
    return { results: attendanceLab(input.fields) };
  }
  if (input?.kind === 'PayrollLab') {
    permit((enabled('Pay estimates') && pay && allowed('Run')) || allowed('ClockModel'));
    await audit('Isolated synthetic payroll');
    return { results: sandbox(input.fields) };
  }
  if (input?.kind === 'CorrectionPreview') {
    permit(allowed('Correction') && pay && enabled('Pay estimates') && allowed('Run'));
    const v = input.fields;
    validate('Correction', v);
    const prior = rows.find((r) => r.kind === 'Run' && r.id === v.run);
    requireThat(
      prior?.lines?.some((l) => l.employee === v.employee) &&
        prior.fields.period < v.period &&
        rows.some((x) => x.kind === 'Reconcile' && x.fields.run === v.run) &&
        amount(v.value) > 0 &&
        !rows.some((r) => r.kind === 'Run' && r.fields.period === v.period),
      'Select a reconciled statement, positive value and later open month',
    );
    await audit('Simulate payroll correction');
    return { results: review364.correction(rows, v) };
  }
  if (input?.kind === 'Estimate') {
    permit(enabled('Pay estimates') && pay && allowed('Run'));
    await audit('Payroll simulation');
    return { estimate: estimate(rows, input.fields) };
  }
  if (input?.kind === 'Station') {
    const outlet = input.fields.outlet;
    permit(
      enabled('Station') &&
        hr &&
        tools?.clock === 'Enabled' &&
        policy?.timekeeping === 'Enabled' &&
        rows.some((x) => x.kind === 'Contract' && x.fields.outlet === outlet),
    );
    const pin = String(randomInt(10000000, 100000000));
    await tx.$executeRaw`insert into workforce_station(property_id,issuer,outlet,digest,expires) values(${p},${who},${outlet},${digest(Buffer.from(pin))},now()+interval '2 minutes') on conflict(property_id,issuer) do update set outlet=excluded.outlet,digest=excluded.digest,expires=excluded.expires`;
    await audit('Create attendance station ' + outlet);
    return { pin, qr: await QRCode.toDataURL(pin) };
  }
  if (input?.kind === 'GenerateRoster') {
    permit(enabled('Roster planner') && hr && allowed('Duty'));
    const f = input.fields;
    return {
      draft: propose(rows, f.start, f.end, f.outlet, f.open, f.close, f.breakMinutes, hotel.now),
    };
  }
  if (input && fromSelf) {
    permit(me && allowed('ApplyLeave'));
    validate('ApplyLeave', input.fields);
    input = { ...input, kind: 'Leave', fields: { ...input.fields, employee: me.id } };
  }
  const fromClock = input?.kind === 'ClockOut';
  if (input && (input.kind === 'ClockIn' || fromClock)) {
    permit(me && rights.self);
    const pin = input.fields.station;
    delete input.fields.station;
    const [station] = pin
      ? await tx.$queryRaw<
          { outlet: string }[]
        >`select outlet from workforce_station where property_id=${p} and digest=${digest(Buffer.from(pin))} and expires>now()`
      : [];
    if (pin) permit(station && enabled('Station'));
    if (!fromClock) {
      permit(clockAllowed);
      const work = rows
        .filter(
          (x) =>
            ['Contract', 'Assignment'].includes(x.kind) &&
            x.fields.employee === me.id &&
            x.fields.start <= hotel.today &&
            x.fields.end >= hotel.today,
        )
        .sort(
          (a, b) =>
            b.fields.start.localeCompare(a.fields.start) ||
            Number(b.kind === 'Assignment') - Number(a.kind === 'Assignment'),
        )[0];
      requireThat(
        !current &&
          work &&
          !rows.some(
            (x) =>
              x.fields.employee === me.id &&
              ((x.kind === 'Exit' && x.fields.day < hotel.today) ||
                (x.kind === 'Leave' &&
                  x.fields.start <= hotel.today &&
                  x.fields.end >= hotel.today)),
          ),
        'Check current shift, leave and employment dates',
      );
      const sealed = crypto.encrypt(
        JSON.stringify({
          arrival: hotel.now,
          outlet: work.fields.outlet,
          reference: 'Clock ' + input.id,
        }),
      );
      await tx.$executeRaw`insert into workforce_clock(property_id,employee,sealed) values(${p},${me.id},${sealed})`;
      const rule = rows.find(
        (r) => r.kind === 'ClockRule' && r.fields.outlet === work.fields.outlet,
      );
      if (rule?.fields.activation === 'Live')
        requireThat(station, 'This outlet requires a station PIN');
      if (station) permit(work.fields.outlet === station.outlet);
      await audit((station ? 'Kiosk check in ' : 'Clock in ') + input.id);
      return { ok: true };
    }
    requireThat(
      current &&
        (!station || station.outlet === current.outlet) &&
        !current.device &&
        current.reference === input.fields.reference,
      'Refresh your active shift',
    );
    await tx.$executeRaw`delete from workforce_clock where property_id=${p} and employee=${me.id}`;
    input = {
      ...input,
      kind: 'Time',
      fields: {
        ...current,
        employee: me.id,
        departure: hotel.now,
        breakMinutes: input.fields.breakMinutes,
      },
    };
  }
  if (!input) {
    await audit(
      'Read ' +
        Object.keys(rights)
          .filter((k) => rights[k])
          .join(','),
    );
    const options = (k: string, key: string) => {
      if (key === 'dutyRef' || key === 'secondDuty')
        return duties(rows)
          .filter((d) =>
            ['AttendanceCase', 'AttendanceCheck'].includes(k)
              ? d.arrival <= hotel.now
              : d.arrival > hotel.now,
          )
          .map((d) => [d.reference, d.reference + ' · ' + d.arrival + ' · ' + d.outlet]);
      if (key === 'vacancy')
        return rows
          .filter((x) => x.kind === 'Vacancy')
          .map((x) => [x.fields.code, x.fields.code + ' · ' + x.fields.position]);
      if (key === 'leaveId')
        return rows
          .filter((r) => r.kind === 'Leave')
          .map((r) => [
            r.id,
            (employees.find((e) => e.id === r.fields.employee)?.fields.number ?? 'Unknown') +
              ' · ' +
              r.fields.leaveType +
              ' · ' +
              r.fields.start +
              ' to ' +
              r.fields.end,
          ]);
      if (key === 'scanId')
        return rows
          .filter(
            (x) =>
              x.kind === 'Document' &&
              !rows.some((t) => t.kind === 'Dispose' && t.fields.scanId === x.id),
          )
          .map((x) => [
            x.id,
            x.fields.documentType + ' · ' + x.fields.reference + ' · ' + x.fields.verifiedThrough,
          ]);
      if (key === 'audience')
        return ['All', ...new Set(staff.map((x) => x.role))].map((s) => [
          s,
          s.replaceAll('_', ' '),
        ]);
      if (key === 'employee' && k === 'StaffPurchase')
        return employees
          .filter((e) => eligibleBuyer(e) && e.fields.login !== who)
          .map((e) => [e.id, e.fields.number + ' · ' + e.fields.legalName]);
      if (key === 'employee' && scoped[k] && !hr)
        return employees.map((e) => [e.id, e.fields.number]);
      if (key === 'employee')
        return employees
          .filter((x) => !['Time', 'Leave', 'Duty'].includes(k) || teamScope({ employee: x.id }))
          .map((e) => [e.id, e.fields.number + ' · ' + e.fields.legalName]);
      if (key === 'login' && k === 'Employee')
        return Array.from(
          new Map(
            staff
              .filter(
                (s) =>
                  !all.some(
                    (x) =>
                      x.kind === 'Employee' && x.decision !== 'Declined' && x.fields.login === s.id,
                  ),
              )
              .map((x) => [x.id, x.name]),
          ),
        );
      if (key === 'login' || key === 'supervisor')
        return Array.from(new Map(staff.map((x) => [x.id, x.name])));
      if (key === 'assignment')
        return Array.from(
          new Map(
            staff
              .filter((x) => !x.outlet && x.id !== who)
              .map((x) => [x.assignment, x.name + ' · ' + x.role]),
          ),
        );
      if (key === 'cycleId')
        return rows
          .filter((x) => x.kind === 'Cycle')
          .map((x) => [x.id, x.fields.code + ' · ' + x.fields.start + ' – ' + x.fields.end]);
      if (key === 'poolId')
        return rows
          .filter((x) => x.kind === 'Pool')
          .map((x) => [x.id, x.fields.period + ' · ' + x.fields.pool]);
      if (key === 'work')
        return rows
          .filter((x) => x.kind === 'Time')
          .map((x) => [x.id, x.fields.arrival + ' · ' + x.fields.reference]);
      if (key === 'grade')
        return Array.from(
          new Set(rows.filter((x) => x.kind === 'Grade').map((x) => x.fields.code)),
        ).map((x) => [x, x]);
      if (key === 'attempt')
        return rows
          .filter((x) => x.kind === 'Payment' && outcome(x, rows) === 'Unknown')
          .map((x) => [
            x.id,
            x.fields.reference +
              ' · ' +
              employees.find((e) => e.id === x.fields.employee)?.fields.number,
          ]);
      if (key === 'supplement')
        return rows
          .filter((x) => x.kind === 'Supplement')
          .map((x) => [x.id, x.fields.period + ' · ' + x.fields.reference + ' · ' + x.fields.net]);
      if (key === 'run' && (k === 'Disburse' || settlementKinds.includes(k) || k === 'Payment'))
        return reconciled
          .filter((x) => !rows.some((t) => t.kind === 'PayrollClose' && t.fields.run === x.id))
          .map((x) => [x.id, x.fields.period + ' · ' + x.fields.reference]);
      if (key === 'run')
        return rows
          .filter((x) => x.kind === 'Run')
          .map((x) => [x.id, x.fields.period + ' · ' + x.fields.reference]);
      if (key === 'calendar')
        return rows
          .filter((x) => x.kind === 'Calendar')
          .map((x) => [x.id, x.fields.scheme + ' · ' + x.fields.deadline]);
    };
    const name = (id: string | null) =>
      id ? (staff.find((x) => x.id === id)?.name ?? 'Inactive account') : '';
    const auditLog = duty('Auditor')
      ? await tx.$queryRaw<
          { actor: string; action: string; recorded: string }[]
        >`select actor,action,recorded::text from workforce_access where property_id=${p} order by recorded desc limit 50`
      : undefined;
    const latest = rows
      .filter(
        (x) =>
          x.kind === 'Run' && rows.some((t) => t.kind === 'Reconcile' && t.fields.run === x.id),
      )
      .sort((a, b) => b.fields.period.localeCompare(a.fields.period))[0];
    const summary =
      admin || has('director') || has('accountant') || pay || review
        ? {
            employeeFiles: String(employees.length),
            exits: String(rows.filter((x) => x.kind === 'Exit').length),
            outstandingObligations: String(
              rows.filter(
                (x) =>
                  x.kind === 'Calendar' &&
                  !rows.some((y) => y.kind === 'Filing' && y.fields.calendar === x.id),
              ).length,
            ),
            latestPeriod: latest?.fields.period ?? 'Awaiting reconciliation',
            ...(latest?.lines && latest.lines.length >= 5
              ? {
                  payees: String(latest.lines.length),
                  payrollCost: (
                    latest.lines.reduce((n, x) => n + amount(x.details.employerCost), 0) / 100
                  ).toFixed(2),
                }
              : {}),
          }
        : undefined;
    const sheets: Sheet[] = [];
    if (hr && enabled('Roster planner') && policy?.timekeeping === 'Enabled')
      sheets.push({
        area: 'Roster',
        title: 'Attendance exceptions · verify before taking action',
        rows: review364.attendanceReview(rows, hotel.now),
      });
    if (hr && enabled('Personnel files')) {
      const audit = await directoryChecks(tx, p, staff, all, hotel.now);
      sheets.push(
        { area: 'People', title: 'Directory matching and missing details', rows: audit.identity },
        { area: 'People', title: 'Account invitations · hotel local time', rows: audit.invites },
        { area: 'People', title: 'Exit access review · active accounts', rows: audit.access },
        {
          area: 'People',
          title: 'Employee evidence due within 60 days',
          rows: expiryWatch(rows, hotel.today),
        },
        {
          area: 'Attendance',
          title: 'Operational shift windows · last 30 days · never payable hours',
          rows: audit.shifts,
        },
      );
      sheets.push({
        area: 'People',
        title: 'Renewal escalations',
        rows: review364.renewals(rows, hotel.today),
      });
      sheets.push({
        area: 'People',
        title: 'Staff migration register',
        rows: Array.from(new Map(staff.map((s) => [s.id, s])).values()).map((s) => {
          const e = all.find(
            (x) => x.kind === 'Employee' && x.decision !== 'Declined' && x.fields.login === s.id,
          );
          const invite = rows
            .filter((x) => x.kind === 'StaffInvite' && x.fields.login === s.id)
            .sort((a, b) => b.fields.verifiedThrough.localeCompare(a.fields.verifiedThrough))[0];
          const expiry = invite?.fields.verifiedThrough || '';
          const directory = audit.directory.get(s.id);
          const excluded =
            !e &&
            rows.find(
              (r) =>
                r.kind === 'StaffExclusion' &&
                r.fields.login === s.id &&
                r.fields.verifiedThrough >= hotel.today,
            );
          return {
            login: s.id,
            name: s.name,
            directoryNumber: directory?.number || '',
            position: directory?.title || '',
            department: directory?.department || '',
            fileId: e?.decision === 'Approved' ? e.id : '',
            pendingNumber:
              e &&
              all.some(
                (r) => r.kind === 'DirectoryNumber' && !r.decision && r.fields.employee === e.id,
              )
                ? 'Pending'
                : '',
            windows: String(directory?.windows ?? 0),
            role: [...new Set(staff.filter((a) => a.id === s.id).map((a) => a.role))].join(', '),
            number: e?.fields.number || '',
            expiry,
            check: staff.some(
              (a) => a.id !== s.id && a.name.trim().toLowerCase() === s.name.trim().toLowerCase(),
            )
              ? ' · Same name'
              : '',
            exclusionThrough: excluded ? excluded.fields.verifiedThrough : '',
            status: excluded
              ? 'Excluded'
              : e
                ? employees.some((a) => a.id === e.id)
                  ? 'Linked'
                  : 'Pending review'
                : !invite
                  ? 'Unlinked'
                  : rows.some((a) => a.kind === 'Starter' && a.fields.inviteId === invite.id)
                    ? 'Details received'
                    : expiry < hotel.today
                      ? 'Expired'
                      : 'Awaiting onboarding',
          };
        }),
      });
      sheets.push({
        area: 'People',
        title: 'Employee file completeness',
        rows: rollout344.completeness(rows, hotel.today),
      });
      sheets.push({
        area: 'People',
        title: 'Staff invitations',
        rows: rows
          .filter((r) => r.kind === 'StaffInvite')
          .map((r) => ({
            invitation: r.id,
            recipient: staff.find((s) => s.id === r.fields.login)?.name || 'Inactive',
            expiry: r.fields.verifiedThrough,
            status: employees.some((e) => e.fields.login === r.fields.login)
              ? 'Registered'
              : rows.some((a) => a.kind === 'Starter' && a.fields.inviteId === r.id)
                ? 'Reviewed'
                : r.fields.verifiedThrough < hotel.today
                  ? 'Expired'
                  : 'Awaiting onboarding',
          })),
      });
    }
    if (allowed('Starter'))
      sheets.push({
        area: 'Self service',
        title: 'My invitation',
        rows: rows
          .filter(
            (r) =>
              r.kind === 'StaffInvite' &&
              r.fields.login === who &&
              r.fields.verifiedThrough >= hotel.today,
          )
          .map((r) => ({ invitation: r.id, expiry: r.fields.verifiedThrough })),
      });
    if ((pay || review) && policy?.preview === 'Enabled') {
      const currentPeriod = hotel.today.slice(0, 7);
      const latestRun = rows.find((r) => r.kind === 'Run');
      const periods = new Set([currentPeriod, latestRun?.fields.period || currentPeriod]);
      sheets.push({
        area: 'Payroll',
        title: 'Payee coverage · current month and most recently approved run',
        rows: [...periods].flatMap((period) =>
          payrollCoverage(
            rows,
            period,
            rows.find((r) => r.kind === 'Run' && r.fields.period === period),
          ),
        ),
      });
      const annualControl = yearControls(rows, reconciled);
      sheets.push(
        {
          area: 'Payroll',
          title: 'Year-to-date register · comparison only',
          rows: annualControl.totals,
        },
        {
          area: 'Payroll',
          title: 'Year totals · opening, monthly and off-cycle detail',
          rows: annualControl.sources,
        },
      );
      sheets.push({
        area: 'Payroll',
        title: 'Payroll migration · calculated minus historical NGN',
        rows: rollout.migration(rows),
      });
      sheets.push({
        area: 'Payroll',
        title: 'Opening balances · trial only',
        rows: rows
          .filter((r) => r.kind === 'OpeningTrial')
          .map((r) => rollout.openingTrial(r.fields)),
      });
    }
    if (hr && enabled('Roster planner'))
      sheets.push({
        area: 'Roster',
        title: 'Relief candidates and NGN forecast · 22–06 nights, premiums excluded, full window',
        rows: rollout.staffing(rows),
      });
    if (hr && policy?.timekeeping === 'Enabled')
      sheets.push({
        area: 'Attendance',
        title: 'Duty and punch exceptions · approved evidence',
        rows: rollout.attendanceAudit(
          rows.filter((x) => x.kind !== 'KioskEvent' || enabled('Station')),
          hotel.now,
          hotel.tz,
        ),
      });
    if (me && rights.self && enabled('My workspace') && enabled('Personnel files'))
      sheets.push({
        area: 'Self service',
        title: 'My renewals',
        rows: rollout.renewals(rows, me.id, hotel.today),
      });
    if (admin)
      sheets.push({
        area: 'QR Admin',
        title: 'Specialist access expiry and incident review',
        rows: ops.accessReview(rows, staff, hotel.today),
      });
    if ((pay || review) && !!latest)
      sheets.push({
        area: 'Payroll',
        title: 'Pre-payment exceptions · latest reconciled period',
        rows: ops.variance(
          rows.filter((x) => x.kind !== 'Run' || reconciled.includes(x)),
          latest!,
        ),
      });
    if (hr && enabled('Roster planner'))
      sheets.push({
        area: 'Roster',
        title: 'Occupancy coverage, leave conflicts and relief needed',
        rows: ops.coverage(rows),
      });
    if (hr && enabled('Personnel files'))
      sheets.push({
        area: 'People',
        title: 'Recruitment, personnel and exit actions',
        rows: ops.cases(rows, hotel.today),
      });
    if (admin) {
      sheets.push({
        area: 'QR Admin',
        title: 'Acceptance evidence by department',
        rows: independentChecks(all, hotel.today),
      });
      if (policy?.timekeeping === 'Enabled')
        sheets.push({
          area: 'QR Admin',
          title: 'Seven clock models · simulated checks',
          rows: clockChecks(),
        });
    }
    if (hr && enabled('Personnel files'))
      sheets.push({
        area: 'People',
        title: 'Employment and grade exceptions',
        rows: contractChecks(rows, hotel.today),
      });
    if (desk)
      sheets.push({
        area: 'Settlement',
        title: 'Four gateways · simulated reconciliation',
        rows: transferChecks(),
      });
    if ((pay || review) && policy?.preview === 'Enabled') {
      sheets.push({
        area: 'Payroll',
        title: 'Parallel register · component differences',
        rows: parallelChecks(rows),
      });
      sheets.push({
        area: 'Compliance',
        title: 'Monthly obligations and filing evidence',
        rows: filingChecks([...rows.filter((r) => r.kind !== 'Run'), ...reconciled]),
      });
    }
    if (admin)
      sheets.push({
        area: 'QR Admin',
        title: 'Department commissioning and training certificates',
        rows: certification(rows, hotel.today),
      });
    if (desk && review)
      sheets.push({
        area: 'Settlement',
        title: 'Independent financial assurance',
        rows: assurance(rows, reconciled),
      });
    if (pay || review)
      sheets.push({
        area: 'Compliance',
        title: 'Submission covers and deadline escalation',
        rows: packets(rows, hotel.today),
      });
    if (pay || review) {
      if (policy?.preview === 'Enabled' && enabled('Hospitality'))
        sheets.push({
          area: 'Payroll',
          title: 'Hospitality compensation reconciliation',
          rows: rewards(rows),
        });
    }
    if ((pay || review) && policy?.preview === 'Enabled')
      sheets.push({
        area: 'Payroll',
        title: 'Independent pay checks and staff variances',
        rows: variances(rows),
      });
    if (hr && policy?.timekeeping === 'Enabled' && enabled('Roster planner')) {
      const shifts = await tx.$queryRaw<
        Data[]
      >`select id shift,"userId" login,coalesce("outletId",'') outlet,
        to_char("startsAt" at time zone ${hotel.tz},'YYYY-MM-DD"T"HH24:MI') arrival,
        to_char("endsAt" at time zone ${hotel.tz},'YYYY-MM-DD"T"HH24:MI') departure
        from staff_shifts where "propertyId"=${p} and status not in ('cancelled','voided') and "startsAt" between now()-interval '31 days' and now() order by "startsAt" desc`;
      sheets.push({
        area: 'Attendance',
        title: 'POS shifts and approved attendance · 31 days · excess requires review',
        rows: posAttendance(rows, shifts, hotel.now),
      });
    }
    if (hr && policy?.timekeeping === 'Enabled' && enabled('Roster planner'))
      sheets.push({
        area: 'Attendance',
        title: 'Attendance exceptions for independent review',
        rows: integrity(all, hotel.now),
      });
    if (hr && enabled('Personnel files'))
      sheets.push({
        area: 'People',
        title: 'Department onboarding coverage',
        rows: onboarding(rows, hotel.today),
      });
    if (me && rights.self && enabled('My workspace') && enabled('Personnel files'))
      sheets.push({
        area: 'Self service',
        title: 'Information requested by HR',
        rows: onboarding(rows, hotel.today, me.id),
      });
    if (hr && enabled('Personnel files'))
      sheets.push({
        area: 'People',
        title: 'Staff imports · identity exceptions',
        rows: linkExceptions(all, staff),
      });
    if ((pay || review) && policy?.preview === 'Enabled')
      sheets.push({
        area: 'Payroll',
        title: 'Current pay · contract and salary controls',
        rows: rates(rows, hotel.today, policy),
      });
    if ((pay || review) && policy?.preview === 'Enabled')
      sheets.push({
        area: 'Payroll',
        title: 'Rehearsal · net pay and prior register',
        rows: verifyLines(rows),
      });
    if (hr && enabled('Roster planner') && policy?.timekeeping === 'Enabled')
      sheets.push({
        area: 'Roster',
        title: 'Attendance · unmatched and partial clock intervals',
        rows: timeCoverage(rows, hotel.today),
      });
    if ((pay || review) && policy?.preview === 'Enabled' && enabled('Executive intelligence'))
      sheets.push({
        area: 'Payroll',
        title: 'Department journals · current staff departments',
        rows: costs(rows, reconciled),
      });
    if (pay || review)
      sheets.push({
        area: 'Compliance',
        title: 'Pension schedule · registration and contribution checks',
        rows: pensionChecks(rows, reconciled),
      });
    if (desk && review)
      sheets.push({
        area: 'Settlement',
        title: 'Payment recovery · simulated decisions only',
        rows: recoveryDrill(),
      });
    if (admin)
      sheets.push({
        area: 'QR Admin',
        title: 'Operational readiness · security, recovery and role training',
        rows: operationalReadiness(rows, hotel.today, staff),
      });
    if (hr && enabled('Personnel files'))
      sheets.push({
        area: 'People',
        title: 'Migration worklist · match existing staff before import',
        rows: migrationBatch(all, staff),
      });
    if (hr && enabled('Personnel files'))
      sheets.push({
        area: 'People',
        title: 'Contract renewals · next 60 days and continuity',
        rows: renewals(rows, hotel.today),
      });
    if (hr && enabled('Roster planner') && policy?.timekeeping === 'Enabled')
      sheets.push({
        area: 'Roster',
        title: 'Attendance · overlapping clock records and replay checks',
        rows: collisions(rows, hotel.today),
      });
    if ((pay || review) && policy?.preview === 'Enabled')
      sheets.push({
        area: 'Payroll',
        title: 'Historical payroll comparison · consecutive registers only · no dispatch',
        rows: trialDelta(rows),
      });
    if ((pay || review) && policy?.preview === 'Enabled' && enabled('Executive intelligence'))
      sheets.push({
        area: 'Payroll',
        title: 'Reconciled payroll · journal preview · unbalanced amounts held',
        rows: journalPreview(reconciled),
      });
    if (pay || review)
      sheets.push({
        area: 'Compliance',
        title: 'Filing versions · rejections and evidence coverage',
        rows: filingVersions(rows, hotel.today),
      });
    if (desk && review)
      sheets.push({
        area: 'Settlement',
        title: 'Dispatch escalation rehearsal · no money sent',
        rows: dispatchScenarios(),
      });
    if (admin)
      sheets.push({
        area: 'QR Admin',
        title: 'Recovery controls · evidence and ownership',
        rows: recoveryAssurance(rows, hotel.today),
      });
    if (admin)
      sheets.push({
        area: 'QR Admin',
        title: 'Launch workbook · role demonstrations and evidence',
        rows: trainingPack(rows, hotel.today),
      });
    if ((pay || review) && policy?.preview === 'Enabled')
      sheets.push({
        area: 'Payroll',
        title: 'Salary structure · current grade envelopes and allowance coverage',
        rows: gradePlan(rows, hotel.today),
      });
    if (hr && enabled('Roster planner') && policy?.timekeeping === 'Enabled')
      sheets.push({
        area: 'Roster',
        title: 'Clock review · unpaired punches and delayed handovers',
        rows: kioskAudit(rows),
      });
    if ((pay || review) && policy?.preview === 'Enabled')
      sheets.push({
        area: 'Payroll',
        title: 'Independent register · payslip variance by employee and component',
        rows: parallelProof(rows),
      });
    if ((pay || review) && policy?.preview === 'Enabled' && enabled('Executive intelligence'))
      sheets.push({
        area: 'Payroll',
        title: 'Period close · independent journal tie-out',
        rows: ledgerProof(rows, reconciled),
      });
    if (admin)
      sheets.push({
        area: 'QR Admin',
        title: 'Security and recovery · renewal calendar',
        rows: assuranceCalendar(rows, hotel.today, controlNames),
      });
    if ((pay || review) && policy?.preview === 'Enabled')
      sheets.push({
        area: 'Payroll',
        title:
          'Contract cost · monthly fixed components before proration, premiums and statutory deductions',
        rows: compensationExposure(rows, hotel.today),
      });
    if ((pay || review) && policy?.preview === 'Enabled')
      sheets.push({
        area: 'Payroll',
        title: 'Departmental fixed pay budget · excludes missing rates and employer charges',
        rows: budgets(rows, hotel.today),
      });
    if ((pay || review) && policy?.preview === 'Enabled')
      sheets.push({
        area: 'Payroll',
        title:
          'Settlement rehearsal · simulated responses on visible pay runs · no bank instructions',
        rows: trialSettlement(rows),
      });
    if (hr && enabled('Personnel files'))
      sheets.push({
        area: 'People',
        title: 'Account commissioning and payroll gaps',
        rows: commissioning(all, staff, hotel.today),
      });
    if (hr && enabled('Personnel files'))
      sheets.push({
        area: 'People',
        title: 'Separation and return decisions',
        rows: rows
          .filter((r) => r.kind === 'Exit')
          .map((e) => {
            const latest = (k: string) =>
              rows.find((x) => x.kind === k && x.fields.employee === e.fields.employee);
            const decision = latest('ReturnReview')?.fields;
            return {
              staff: employees.find((x) => x.id === e.fields.employee)?.fields.number || '—',
              lastDay: e.fields.day,
              settlement: latest('ExitSignoff') ? 'Signed' : 'Pending',
              eligibility:
                decision && decision.verifiedThrough >= hotel.today
                  ? decision.eligibility
                  : 'Review required',
              renew: decision?.verifiedThrough || '—',
            };
          }),
      });
    if ((pay || review) && policy?.preview === 'Enabled')
      sheets.push({
        area: 'Payroll',
        title: 'Journal reconciliation by liability and account',
        rows: journalControl(rows, reconciled),
      });
    if (hr && enabled('Personnel files'))
      sheets.push({
        area: 'People',
        title: 'Employee coverage and reporting lines',
        rows: personnelReview(rows, staff, hotel.today),
      });
    if (hr && enabled('Personnel files'))
      sheets.push({
        area: 'People',
        title: 'Approved contact directory',
        rows: employees.map((e) => {
          const latest =
            rows.find(
              (r) => ['Profile', 'MyContacts'].includes(r.kind) && r.fields.employee === e.id,
            ) ?? e;
          const { contact, emergency, residence } = latest.fields;
          return {
            number: e.fields.number,
            name: e.fields.legalName,
            contact,
            emergency,
            residence,
          };
        }),
      });
    if (admin)
      sheets.push({
        area: 'QR Admin',
        title: 'Acceptance and recovery',
        rows: acceptance(rows, hotel.today),
      });
    if (desk && review) {
      const alerts = await tx.$queryRaw<
        Data[]
      >`select e.type as event,d.status as delivery,count(*)::text as affected,max(d.attempts)::text as attempts,
      case when d.status='dead_letter' then 'Verify endpoint and replay event only' else 'Monitor automatic retry' end as response
      from webhook_events e join webhook_deliveries d on d."eventId"=e.id
      where e."propertyId"=${p} and (e.type like 'transfer.%' or e.type like 'payroll.%')
      and (d.status='dead_letter' or (d.status='pending' and d.attempts>0))
      group by e.type,d.status order by e.type,d.status`;
      sheets.push({
        area: 'Settlement',
        title: 'Webhook delivery exceptions · never resend funds',
        rows: alerts,
      });
    }
    if (desk && review)
      sheets.push({
        area: 'Settlement',
        title: 'Independent payroll checks',
        rows: controlExceptions(rows, reconciled, hotel.today),
      });
    if ((pay || review) && enabled('Executive intelligence') && policy?.preview === 'Enabled')
      sheets.push({
        area: 'Payroll',
        title: 'Payroll to general ledger · monthly and annual controls',
        rows: ledgerBridge(rows, reconciled),
      });
    if (hr && enabled('Hospitality'))
      sheets.push({
        area: 'Hospitality',
        title: 'Department scorecards',
        rows: departmentScores(rows),
      });
    if (me && rights.self && enabled('My workspace'))
      sheets.push({
        area: 'Self service',
        title: 'My schedule and deadlines',
        rows: myAgenda(rows, me.id, hotel.today),
      });
    if ((pay || review) && policy?.preview === 'Enabled')
      sheets.push({
        area: 'Payroll',
        title: 'Migration and parallel certification',
        rows: comparePeriod(rows),
      });
    if (hr && enabled('Roster planner') && policy?.timekeeping === 'Enabled')
      sheets.push({
        area: 'Roster',
        title: 'Rotation and attendance · 30 days either side of today',
        rows: shiftLoad(rows, hotel.today),
      });
    if (hr && enabled('Personnel files'))
      sheets.push({
        area: 'People',
        title: 'Employee file timeline',
        rows: personnelHistory(rows, hotel.today),
      });
    if (admin)
      sheets.push({
        area: 'QR Admin',
        title: 'Payroll launch centre',
        rows: launchSteps(rows, hotel.today, staff),
      });
    if ((pay || review) && enabled('Executive intelligence') && policy?.preview === 'Enabled')
      sheets.push({
        area: 'Payroll',
        title: 'Month-end staffing · estimate using up to three prior registers',
        rows: monthlyReadiness(rows, reconciled, hotel.today.slice(0, 7)),
      });
    if (desk && review)
      sheets.push({
        area: 'Settlement',
        title: 'Payroll exceptions · independent review',
        rows: payAnomalies(rows),
      });
    if (pay || review)
      sheets.push({
        area: 'Compliance',
        title: 'Filing escalation and evidence queue',
        rows: filingActions(rows, hotel.today),
      });
    if ((pay || review) && enabled('Executive intelligence') && policy?.preview === 'Enabled')
      sheets.push({
        area: 'Payroll',
        title: 'Department variance · reconciled pay at staff file department',
        rows: departmentBudget(rows, reconciled),
      });
    if (hr && enabled('Hospitality'))
      sheets.push({
        area: 'Hospitality',
        title: 'Outlet productivity and peer comparison',
        rows: teamProductivity(rows),
      });
    if (me && rights.self && enabled('My workspace'))
      sheets.push({
        area: 'Self service',
        title: 'My salary and deduction changes',
        rows: myChanges(personal()),
      });
    if ((pay || review) && policy?.preview === 'Enabled')
      sheets.push({
        area: 'Payroll',
        title: 'Historical parallel register · system less independent',
        rows: parallelLedger(rows),
      });
    if (hr && enabled('Roster planner') && policy?.timekeeping === 'Enabled')
      sheets.push({
        area: 'Roster',
        title: 'Next week · four prior weekday staffing targets',
        rows: forecastDemand(rows, hotel.today),
      });
    if (hr && enabled('Personnel files'))
      sheets.push({
        area: 'People',
        title: 'Onboarding progress and renewals',
        rows: induction(rows, hotel.today),
      });

    if (desk)
      sheets.push({
        area: 'Settlement',
        title: 'Payee risk review · masked evidence',
        rows: riskReview(rows, hotel.today),
      });

    if ((pay || review) && policy?.preview === 'Enabled')
      sheets.push({
        area: 'Payroll',
        title: 'Outlet costs · reconciled pay by current approved hours or contract',
        rows: reconciled.flatMap((run) => costBook(run, rows)),
      });

    if (hr && policy?.training === 'Enabled')
      sheets.push({
        area: 'People',
        title: 'Appraisal progress and deadlines',
        rows: followUp(rows, hotel.today, false),
      });
    if (hr && policy?.cases === 'Enabled')
      sheets.push({
        area: 'People',
        title: 'Restricted case deadlines and appeals',
        rows: followUp(rows, hotel.today, true),
      });

    if ((pay || review) && enabled('Hospitality') && policy?.servicePool === 'Enabled')
      sheets.push({
        area: 'Payroll',
        title: 'Hospitality earnings · source to payee',
        rows: earnings(rows),
      });

    if ((pay || review) && policy?.preview === 'Enabled')
      sheets.push({
        area: 'Payroll',
        title: 'Pay components and change since last reconciled period',
        rows: rows.filter((r) => r.kind === 'Run').flatMap((r) => payBridge(r, reconciled)),
      });

    if (hr && policy?.timekeeping === 'Enabled' && enabled('Roster planner'))
      sheets.push({
        area: 'Attendance',
        title: 'Completed shifts · follow-up queue',
        rows: timeQueue(rows, hotel.now).filter((d) => !['Certified', 'Excused'].includes(d.next)),
      });

    if (hr && policy?.timekeeping === 'Enabled' && enabled('Roster planner'))
      sheets.push({
        area: 'Roster',
        title: 'Daily targets and hourly presence · midnight to 23:00 before breaks',
        rows: coverage(rows, hotel.today, '9999-12-31'),
      });
    if (hr && enabled('Personnel files'))
      sheets.push({
        area: 'People',
        title: 'File quality and possible duplicates',
        rows: fileReview(rows, hotel.today),
      });
    const controls = sheets.map(({ area, title, rows: items }) => ({
      area,
      title,
      total: items.length,
      pending: items.filter(
        (x) =>
          x.flags ||
          (x.action && x.action !== 'Current') ||
          (x.next && x.next !== 'Complete') ||
          +x.shortfall > 0 ||
          (x.check && x.check !== 'Balanced') ||
          (x.status && x.status !== 'Included in service total') ||
          x.basis === 'Review',
      ).length,
    }));
    if (desk && review)
      sheets.push({
        area: 'Settlement',
        title: 'Payroll readiness · approved evidence by run',
        rows: reconciled.map((r) => {
          const hasEvidence = (kind: string) =>
            rows.some((t) => t.kind === kind && t.fields.run === r.id);
          const positionNow = position(r, rows);
          return {
            period: r.fields.period,
            register: r.fields.reference,
            parallel: hasEvidence('ParallelCheck') ? 'Recorded' : 'Pending',
            rehearsal: hasEvidence('Rehearsal') ? 'Simulated' : 'Pending',
            statement: hasEvidence('Statement') ? 'Matched' : 'Check evidence',
            balance: positionNow.outstanding,
            close: hasEvidence('PayrollClose')
              ? 'Closed'
              : positionNow.ready
                ? 'Ready for review'
                : 'Resolve exceptions',
          };
        }),
      });
    if (pay || review)
      sheets.push({
        area: 'Compliance',
        title: 'Submission tracker · portal acknowledgements',
        rows: filingControl(rows, hotel.today),
      });
    if ((pay || review) && desk)
      sheets.push({
        area: 'Compliance',
        title: 'Reconciled payroll · remittances and filing exceptions by creditor',
        rows: filingReconciliation(
          rows,
          reconciled.map((r) => position(r, rows)),
          hotel.today,
        ),
      });
    if (pay || review)
      sheets.push({
        area: 'Payroll',
        title: 'Exit settlement · compare before sign-off',
        rows: rows
          .filter((r) => r.kind === 'ExitEstimate')
          .flatMap((r) =>
            (r.lines ?? []).map((l) => {
              const run = reconciled.find((t) => t.fields.period === r.fields.period);
              const final = run?.lines?.find((f) => f.employee === l.employee);
              const certified = rows.find(
                (t) => t.kind === 'ExitSignoff' && t.fields.employee === l.employee,
              );
              return {
                staff: l.number,
                period: r.fields.period,
                leave: l.details.leaveValue,
                estimate: l.details.net,
                monthlyNet: final?.details.net ?? 'Pending',
                variance: final ? money(amount(final.details.net) - amount(l.details.net)) : '—',
                clearance: rows.some(
                  (t) => t.kind === 'Clearance' && t.fields.employee === l.employee,
                )
                  ? 'Checked'
                  : 'Pending',
                signoff: certified?.fields.reference ?? 'Pending',
              };
            }),
          ),
      });
    if (pay || review)
      sheets.push({
        area: 'Payroll',
        title: 'Cycle ledger · net remaining after monthly credits',
        rows: cycleRegister(rows),
      });
    if (hr && policy?.timekeeping === 'Enabled' && enabled('Roster planner'))
      sheets.push({
        area: 'Attendance',
        title: 'Supervisor verification · completed duties',
        rows: attendanceReview(rows, hotel.today),
      });
    if (hr && policy?.timekeeping === 'Enabled' && enabled('Roster planner'))
      sheets.push({
        area: 'Roster',
        title: 'Staffing gaps · candidates by lowest monthly minutes',
        rows: staffingPlan(rows, hotel.today),
      });
    if (hr && policy?.timekeeping === 'Enabled' && enabled('Roster planner'))
      sheets.push({
        area: 'Attendance',
        title: 'Roster exceptions · completed days only',
        rows: exceptions(rows, hotel.today),
      });
    if (enabled('Executive intelligence') && (owner || grant('workforceInsights'))) {
      const scopeIds = user.roles
        .filter((r) => !r.outletId && r.role === 'group_admin')
        .map((r) => r.propertyId);
      const switches = owner
        ? await tx.$queryRaw<{ property: string; sealed: string }[]>`
 select w.property_id as property,w.sealed from workforce_records w
 join properties h on h.id=w.property_id and h.status='active'
 where w.kind='ModuleSwitch' and w.decision='Approved' and w.property_id=any(${scopeIds}::text[]) and w.property_id<>${p}
 and exists(select from role_assignments a where a."propertyId"=w.property_id and a."userId"=${who} and a.role='group_admin' and a."outletId" is null and coalesce(a.scope,'')<>'unassigned') order by w.decided desc`
        : [];
      const allowedIds = scopeIds.filter(
        (id) =>
          switches
            .filter((s) => s.property === id)
            .map((s) => JSON.parse(crypto.decrypt(s.sealed)).fields as Data)
            .find((v) => v.featureName === 'Executive intelligence')?.activation !== 'Paused',
      );
      const stats = await tx.$queryRaw<Data[]>`
 select h.name as property,h."baseCurrency" as currency,count(*) filter(where w.kind='Employee')::text as registered,
 count(*) filter(where w.kind='Exit')::text as separations,
 count(*) filter(where w.kind='Reconcile')::text as reconciliations
 from properties h join workforce_records w on w.property_id=h.id and w.decision='Approved'
 where h.status='active' and (h.id=${p} or (${owner} and h.id=any(${allowedIds}::text[]) and exists(select from role_assignments a where a."propertyId"=h.id and a."userId"=${who} and a.role='group_admin' and a."outletId" is null and coalesce(a.scope,'')<>'unassigned')
 ))
 group by h.id,h.name,h."baseCurrency" order by h.name`;
      sheets.push({
        area: 'Insights',
        title: 'Property comparison · lifetime approved records',
        rows: stats,
      });
    }

    if (pay || review)
      sheets.push({
        area: 'Payroll',
        title: 'Approved period pay · reconcile before settlement',
        rows: rows
          .filter((r) => r.kind === 'CyclePay')
          .flatMap((r) =>
            (r.lines ?? []).map((l) => ({
              staff: l.number,
              ...l.details,
              reference: r.fields.reference,
            })),
          ),
      });
    if (
      enabled('Executive intelligence') &&
      (admin || has('director') || pay || review || has('accountant'))
    )
      sheets.push(
        labourVariance(rows, reconciled),
        ...workforceTrends(rows, reconciled, hotel.today),
      );
    if (desk || admin) {
      const windows = await tx.$queryRaw<
        Data[]
      >`select gateway,case when paused then 'Paused' when earliest>now() then 'Scheduled' else 'Policy controlled' end as dispatch,to_char(earliest at time zone 'UTC','YYYY-MM-DD HH24:MI') as "earliestUTC" from payroll_window where property_id=${p}`;
      sheets.push({
        area: admin ? 'QR Admin' : 'Settlement',
        title: 'Dispatch windows · queued instructions',
        rows: windows,
      });
      if (desk) {
        const routes = rows.filter(
          (r, i) =>
            r.kind === 'RouteQuote' &&
            rows.findIndex((t) => t.kind === r.kind && t.fields.gateway === r.fields.gateway) ===
              i &&
            r.fields.verifiedThrough >= hotel.today,
        );
        sheets.push({
          area: 'Settlement',
          title: 'Whole-run funding estimates · includes already paid amounts, no transfer',
          rows: reconciled.slice(0, 12).flatMap((run) =>
            routes.map(({ fields: f }) => ({
              period: run.fields.period,
              gateway: f.gateway,
              evidence: certified(f.gateway) ? 'Current' : 'Needs test',
              ...quote(
                run.lines!.map((l) => amount(l.details.net)),
                amount(f.fee),
                amount(f.percent),
                amount(f.budget),
              ),
              validThrough: f.verifiedThrough,
            })),
          ),
        });
        const queue = await tx.$queryRaw<
          {
            gateway: string;
            batch: string;
            day: string;
            sealed: string;
            status: string;
            monitor: string;
            checks: string;
            reference: string;
            due: string;
          }[]
        >`select batch,to_char(updated at time zone (select "timeZone" from properties where id=${p}),'YYYY-MM-DD HH24:MI') as day,gateway,sealed,status,monitor,checks::text,reference,to_char(due at time zone 'UTC','YYYY-MM-DD HH24:MI') due from payroll_dispatch where property_id=${p} order by updated desc`;
        const totals = new Map<
          string,
          { gateway: string; status: string; count: number; value: number }
        >();
        for (const r of queue) {
          const status = r.monitor === 'normal' ? r.status : r.monitor;
          const key = r.gateway + '/' + status;
          const t = totals.get(key) ?? { gateway: r.gateway, status, count: 0, value: 0 };
          t.value += (JSON.parse(crypto.decrypt(r.sealed)) as Instruction).minor;
          t.count++;
          totals.set(key, t);
        }
        sheets.push(
          {
            area: 'Settlement',
            title: 'End-of-day transfer batches · current outcomes by last activity',
            rows: ops.settlementCutoff(
              queue.map((x) => ({
                ...x,
                minor: (JSON.parse(crypto.decrypt(x.sealed)) as Instruction).minor,
              })),
            ),
          },
          {
            area: 'Settlement',
            title: 'Treasury · all transfer instructions by outcome',
            rows: [...totals.values()].map((t) => ({
              gateway: t.gateway,
              status: t.status,
              count: String(t.count),
              amountNGN: money(t.value),
            })),
          },
          {
            area: 'Settlement',
            title: 'Pending instructions and investigations',
            rows: queue
              .filter((r) => r.monitor !== 'normal' || !['cleared', 'rejected'].includes(r.status))
              .map(({ gateway, status, reference, checks, due, monitor }) => ({
                gateway,
                reference,
                status,
                checks,
                monitor,
                nextUTC: due,
                escalation: dispatchPriority(status, monitor, Number(checks), due, new Date()),
                action: recoveryAction(status, monitor, Number(checks)),
              })),
          },
        );
      }
    }

    sheets.push(
      ...centre(rows, reconciled, hotel.today, {
        admin,
        hr,
        pay,
        review,
        treasury,
        team: team.map((e) => e.id),
        me: rights.self && enabled('My workspace') ? me?.id : undefined,
        now: hotel.now,
        lead: admin || has('director') || has('accountant'),
      }),
    );
    if (enabled('Executive intelligence'))
      sheets.push(
        ...insights(
          rows,
          reconciled,
          hotel.today,
          admin || has('director') || has('accountant') || pay || review,
          team.map((x) => x.id),
          has('stock_keeper'),
        ),
      );
    if (me && rights.self && enabled('My workspace')) {
      const own = rows.filter((x) => x.fields.employee === me.id);
      sheets.push({
        area: 'Self service',
        title: 'My HR requests',
        rows: all
          .filter((r) => r.kind === 'Request' && r.author === who)
          .map((r) => ({
            request: r.fields.requestType,
            from: r.fields.start,
            to: r.fields.end,
            reference: r.fields.reference,
            status: r.decision ?? 'Awaiting review',
            response: r.comment ?? '—',
          })),
      });
      const expose = (title: string, kinds: string[], keys: string[]) =>
        sheets.push({
          area: 'Self service',
          title,
          rows: own
            .filter((x) => kinds.includes(x.kind))
            .map((x) => Object.fromEntries(keys.map((k) => [k, x.fields[k] ?? '—']))),
        });
      expose(
        'My employment and transfers',
        ['Contract', 'Assignment'],
        ['start', 'end', 'grade', 'outlet'],
      );
      expose(
        'My performance and training',
        ['Milestone'],
        ['milestone', 'day', 'goal', 'percent', 'verifiedThrough'],
      );
      expose(
        'My welfare entitlements',
        ['WelfareAward'],
        ['welfareType', 'start', 'end', 'units', 'reference'],
      );
      expose(
        'My appraisals',
        ['StaffAppraisal'],
        ['period', 'appraisalResult', 'goal', 'deadline'],
      );
      expose(
        'My separation checklist',
        ['ExitStep'],
        ['handoverStep', 'milestoneStatus', 'owner', 'deadline', 'reference'],
      );
      expose('My goal progress', ['GoalCheck'], ['period', 'goal', 'percent', 'deadline']);
      expose('My verified bank record', ['Bank'], ['bank', 'lastFour', 'verifiedThrough']);
      expose('My documents and renewals', ['Document'], ['documentType', 'verifiedThrough']);
      if (policy?.statements === 'Enabled')
        sheets.push({
          area: 'Self service',
          title: 'My approved period calculations · not proof of payment',
          rows: own
            .filter((x) => x.kind === 'CyclePay')
            .flatMap((x) => (x.lines ?? []).map((l) => l.details)),
        });
      expose('My benefits', ['Benefit'], ['benefit', 'provider', 'start', 'end']);
      expose(
        'My equipment and accommodation',
        ['Custody'],
        ['day', 'assetType', 'assetTag', 'movement'],
      );
      if (policy?.timekeeping === 'Enabled')
        expose('My approved hours', ['Time'], ['arrival', 'departure', 'outlet', 'breakMinutes']);
      if (policy?.statements === 'Enabled') {
        const schedule = repayments(own);
        sheets.push({
          area: 'Self service',
          title: 'My loan schedule · projected balances',
          rows: schedule.map(({ loan, period, instalment, scheduledBalance }) => ({
            loan,
            period,
            instalment,
            scheduledBalance,
          })),
        });
        sheets.push({
          area: 'Self service',
          title: 'My tax and pension · employer remittance status',
          rows: reconciled.flatMap((run) => {
            const line = run.lines?.find((l) => l.employee === me.id);
            if (!line) return [];
            const status = (key: string) => {
              const liability = position(run, rows).liabilities.find((l) => l.creditor === key);
              return !liability
                ? 'None due'
                : +liability.remaining === 0
                  ? 'Employer recorded settlement'
                  : 'Outstanding';
            };
            return [
              {
                period: run.fields.period,
                paye: line.details.paye,
                taxBatch: status('PAYE'),
                employeePension: line.details.employeePension,
                employerPension: line.details.employerPension,
                pensionBatch: status('Pension'),
              },
            ];
          }),
        });
      }
    }

    if (desk && enabled('Treasury rehearsal')) {
      const latest = rows.find((r) => r.kind === 'Rehearsal');
      if (latest)
        sheets.push({
          area: 'Settlement',
          title: 'Scenario comparison · latest approved simulation only',
          rows: outcomes.map((scenario) => {
            const events = dryRun({ ...latest.fields, scenario });
            const sum = (key: 'debited' | 'reserved') =>
              money(events.reduce((n, x) => n + amount(x[key]), 0));
            return {
              gateway: latest.fields.gateway,
              reference: latest.fields.reference,
              scenario,
              debited: sum('debited'),
              reserved: sum('reserved'),
              actions: String(events.filter((x) => x.action !== 'No action').length),
              result: events.find((x) => x.result !== 'No payment')?.result ?? 'No payment',
            };
          }),
        });
    }
    if (hr && enabled('Hospitality')) sheets.push(...operations(rows, hotel.today));
    if (desk)
      sheets.push({
        area: 'Settlement',
        title: 'Rehearsals · current beneficiary checks · no funds sent',
        rows: rows
          .filter((r) => r.kind === 'Rehearsal')
          .slice(0, 10)
          .flatMap((r) => dryRun(r.fields)),
      });
    if ((pay || review) && tools?.exports === 'Enabled') {
      sheets.push({
        area: 'Compliance',
        title: 'Statutory evidence audit trail',
        rows: rows
          .filter((r) =>
            ['Filing', 'Remittance', 'Statement', 'PortalReceipt', 'FilingStage'].includes(r.kind),
          )
          .map((r) => ({
            entry: forms[r.kind].title,
            reference: r.fields.reference ?? r.id,
            period:
              rows.find((t) => t.id === (r.fields.run || r.fields.calendar))?.fields.period ?? '—',
            day: r.fields.day ?? '—',
            submitted: name(r.author),
            checked: name(r.reviewer),
            outcome: r.fields.response ?? r.fields.stage ?? 'Approved',
          })),
      });
      const monthly = reconciled.flatMap((run) =>
        position(run, rows).liabilities.map((l) => ({ period: run.fields.period, ...l })),
      );
      for (const scheme of ['PAYE', 'Pension', 'NHF', 'Health', 'NSITF', 'ITF', 'Group life']) {
        const register = monthly.filter((x) => x.creditor === scheme);
        const calendar = obligations(rows, hotel.today).filter((x) =>
          x.scheme.toLowerCase().includes(scheme.toLowerCase()),
        );
        const annual = [...new Set(register.map((x) => x.period.slice(0, 4)))]
          .sort()
          .map((year) => {
            const list = register.filter((x) => x.period.startsWith(year));
            const sum = (k: 'remaining' | 'applied' | 'due') =>
              money(list.reduce((s, x) => s + amount(x[k]), 0));
            return {
              year,
              assessed: sum('due'),
              paid: sum('applied'),
              outstanding: sum('remaining'),
            };
          });
        sheets.push(
          {
            area: scheme,
            title: 'Filing checklist · ' + scheme,
            rows: calendar.length
              ? calendar
              : [
                  {
                    scheme,
                    authority: 'Add an obligation in QR Admin',
                    owner: 'Unassigned',
                    deadline: '—',
                    status: 'Setup required',
                    route: '—',
                    response: '—',
                    receipt: '—',
                    verified: '—',
                    amount: '—',
                  },
                ],
          },
          { area: scheme, title: 'Annual reconciliation · ' + scheme, rows: annual },
          {
            area: scheme,
            title: 'Monthly payment advice · ' + scheme,
            rows: register.map((x) => ({
              ...x,
              ageMonths: +x.remaining
                ? String(
                    (+hotel.today.slice(0, 4) - +x.period.slice(0, 4)) * 12 +
                      +hotel.today.slice(5, 7) -
                      +x.period.slice(5, 7),
                  )
                : '—',
            })),
          },
        );
      }
    }
    if (pay || review)
      sheets.push({
        area: 'Payroll',
        title: 'Net pay changes and exceptions',
        rows: changes(reconciled),
      });
    if (hr) {
      sheets.push({
        area: 'Attendance',
        title: 'Approved daily register',
        rows: rows
          .filter((x) => x.kind === 'Time')
          .map((x) => ({
            staff: employees.find((e) => e.id === x.fields.employee)?.fields.number ?? '',
            arrival: x.fields.arrival,
            departure: x.fields.departure,
            outlet: x.fields.outlet,
            minutes: String(interval(x.fields).minutes),
            source: x.author.startsWith('clock/') ? 'Terminal' : 'Staff',
          }))
          .sort((a, b) => b.arrival.localeCompare(a.arrival)),
      });
      sheets.push({
        area: 'Attendance',
        title: 'Terminal synchronisation',
        rows: [
          ...new Set(rows.filter((x) => x.kind === 'ClockDevice').map((x) => x.fields.deviceCode)),
        ].map((device) => {
          const events = all
            .filter((x) => x.author === 'clock/' + device && x.kind === 'PunchFile')
            .sort((a, b) => +b.created - +a.created);
          const binding = rows.find(
            (x) => x.kind === 'ClockModel' && x.fields.deviceCode === device,
          )?.fields;
          return {
            device,
            model: binding?.terminalModel ?? 'Unbound',
            binding: binding?.activation ?? '—',
            lastIntervalUTC: events[0]?.created.toISOString() ?? 'None',
            pending: String(events.filter((x) => !x.decision).length),
            declined: String(events.filter((x) => x.decision === 'Declined').length),
          };
        }),
      });
    }
    if (hr && enabled('Personnel files')) sheets.push(...directory(rows, hotel.today));
    if (admin || desk) {
      const queued = await tx.$queryRaw<
        { gateway: string; sealed: string; status: string }[]
      >`select gateway,sealed,status from payroll_dispatch where property_id=${p} and status not in ('cleared','rejected')`;
      sheets.push({
        title: 'Treasury · NGN funding and exceptions',
        area: desk ? 'Settlement' : 'QR Admin',
        rows: descriptor('gateway').options!.map((gateway) => {
          const key = profileKey(gateway);
          const sample = all.find(
            (x) =>
              x.fields.gateway === gateway &&
              ((x.kind === 'Liquidity' && x.decision !== 'Declined' && x.fields.merchant === key) ||
                (x.kind === 'WalletProof' && x.decision === 'Approved')),
          )?.fields;
          const rule = rows.find(
            (x) => x.kind === 'PayoutPolicy' && x.fields.gateway === gateway,
          )?.fields;
          const pending = queued.filter((t) => t.gateway === gateway);
          const due = pending.reduce(
            (sum, x) => sum + (JSON.parse(crypto.decrypt(x.sealed)) as Instruction).minor,
            0,
          );
          const available = sample?.available ?? sample?.value;
          let status = 'Unconfigured';
          try {
            credentials(p, gateway, key);
            status =
              rule?.activation === 'Live' && rule.verifiedThrough >= hotel.today
                ? 'Enabled'
                : 'Paused';
          } catch {
            /* No valid profile */
          }
          return {
            gateway,
            profile: key,
            certification: certified(gateway) ? 'Current' : 'Test evidence required',
            status,
            available: available ?? 'Unknown',
            asOf: sample?.sampled ?? sample?.day ?? '—',
            pending: money(due),
            shortfall: available ? money(Math.max(0, due - amount(available))) : 'Unknown',
            attention: String(pending.filter((x) => x.status === 'attention').length),
          };
        }),
      });
    }
    if (me && rights.self) {
      const payments = await tx.$queryRaw<
        Data[]
      >`select reference,case when monitor in ('reversed','disputed') then 'Contact payroll' else status end as status,to_char(updated at time zone 'UTC','YYYY-MM-DD HH24:MI') as "updatedUTC" from payroll_dispatch where property_id=${p} and employee=${me.id} order by updated desc limit 20`;
      sheets.push({ area: 'Overview', title: 'My salary payment updates', rows: payments });
    }
    if (desk) {
      const cases = await tx.$queryRaw<
        Data[]
      >`select reference,gateway,status,monitor,checks::text from payroll_dispatch where property_id=${p} and (monitor in ('reversed','disputed') or status='attention' or (status='checking' and checks>=8)) order by updated`;
      sheets.push({
        area: 'Settlement',
        title: 'Investigate with provider',
        rows: cases.map((x) => {
          const c = rows.find(
            (t) => t.kind === 'TransferCase' && t.fields.original === x.reference,
          )?.fields;
          return { ...x, owner: c?.owner ?? 'Treasury lead', deadline: c?.deadline ?? 'Now' };
        }),
      });
    }
    if (review || pay || admin) {
      const due = obligations(rows, hotel.today);
      sheets.push({
        area: 'Compliance',
        title: 'Filing calendar and provider responses',
        rows: due,
      });
      sheets.push({
        area: 'Compliance',
        title: 'Pension file route',
        rows: [
          {
            provider: provider?.provider ?? 'Choose a provider in QR Admin',
            export: provider?.activation === 'Live' ? 'Mandatory contributions CSV' : 'Disabled',
            submission: 'Manual portal upload',
          },
        ],
      });
      if (pay || review)
        sheets.push({
          area: 'Compliance',
          title: 'Parallel payroll checks',
          rows: reconciled.flatMap((run) => {
            const baseline = rows.find(
              (t) => t.kind === 'ParallelCheck' && t.fields.run === run.id,
            );
            return [
              {
                period: run.fields.period,
                reference: run.fields.reference,
                status: baseline
                  ? comparison(run.lines!, baseline.fields.providerLines).some(
                      (r) => r.result === 'Review',
                    )
                    ? 'Resolve differences'
                    : 'Matched'
                  : 'Awaiting comparison',
              },
            ];
          }),
        });
      sheets.push({
        area: 'Overview',
        title: 'Statutory deadlines and filing evidence',
        rows: due,
      });
    }
    if (hr && policy?.timekeeping === 'Enabled')
      sheets.push({
        area: 'Roster',
        title: 'Attendance follow-up',
        rows: rosterReport(rows, hotel.now)
          .filter((d) => +d.earlyMinutes > 0 || ['Late', 'Absent', 'Due'].includes(d.attendance))
          .map((d) => ({
            ...d,
            employee: employees.find((e) => e.id === d.employee)?.fields.number || '',
            disposition:
              rows.find((r) => r.kind === 'AttendanceCase' && r.fields.dutyRef === d.duty)?.fields
                .disposition || 'Open',
          })),
      });
    if (hr) {
      const active = employees.filter(
        (e) =>
          !rows.some(
            (r) => r.kind === 'Exit' && r.fields.employee === e.id && r.fields.day < hotel.today,
          ),
      );
      const tree = active.map((e) => {
        const x = profile(e.id)!.fields;
        return {
          staff: e.fields.number,
          name: e.fields.legalName,
          department: x.department,
          position: x.position,
          supervisor:
            employees.find((t) => t.fields.login === x.supervisor)?.fields.legalName ||
            x.supervisor ||
            'Unassigned',
        };
      });
      sheets.push(
        { area: 'People', title: 'Reporting lines', rows: tree },
        {
          area: 'People',
          title: 'Headcount',
          rows: [...new Set(tree.map((x) => x.department))].map((department) => ({
            department,
            people: String(tree.filter((x) => x.department === department).length),
          })),
        },
      );
      const latest = rows.filter(
        (x, i) =>
          ['Custody', 'Milestone', 'Fitness', 'Succession'].includes(x.kind) &&
          rows.findIndex(
            (y) =>
              y.kind === x.kind &&
              (x.kind === 'Custody'
                ? x.fields.assetTag.toLowerCase() === y.fields.assetTag.toLowerCase()
                : x.fields.employee === y.fields.employee &&
                  x.fields.goal === y.fields.goal &&
                  x.fields.milestone === y.fields.milestone),
          ) === i,
      );
      const name = (x: RecordRow) =>
        employees.find((e) => e.id === x.fields.employee)?.fields.number || '';
      sheets.push(
        {
          area: 'People',
          title: 'Outstanding handovers',
          rows: latest
            .filter((x) => x.kind === 'Custody' && x.fields.movement === 'Issue')
            .map((x) => ({
              staff: name(x),
              item: x.fields.assetType,
              unit: x.fields.assetTag,
              since: x.fields.day,
            })),
        },
        {
          area: 'People',
          title: 'Reviews due within 30 days',
          rows: latest
            .filter((x) => x.fields.verifiedThrough <= dayOffset(hotel.today, 30))
            .map((x) => ({
              staff: name(x),
              review: x.fields.milestone || x.kind,
              due: x.fields.verifiedThrough,
              status: x.fields.verifiedThrough < hotel.today ? 'Expired' : 'Due soon',
            })),
        },
      );
    }
    const filingGroups = new Map<string, { kind: string; group: string }[]>();
    if ((pay || review) && tools?.exports === 'Enabled')
      for (const run of reconciled) {
        const entries = (run.lines ?? []).map(
          (l) =>
            rows.find(
              (x) =>
                x.kind === 'Declaration' &&
                (l.declaration
                  ? x.id === l.declaration
                  : x.fields.employee === l.employee &&
                    x.fields.year === run.fields.period.slice(0, 4)),
            )?.fields,
        );
        filingGroups.set(
          run.id,
          ['authority', 'pfa'].flatMap((key) =>
            [...new Set(entries.map((d) => d?.[key] || '').filter(Boolean))]
              .sort()
              .map((group) => ({
                kind: key === 'pfa' ? 'PensionSchedule' : 'PAYESchedule',
                group,
              })),
          ),
        );
      }
    const records = all.filter(canSee).map((r) => ({
      ...r,
      filingGroups: filingGroups.get(r.id),
      reconciled:
        r.kind === 'Run' && rows.some((x) => x.kind === 'Reconcile' && x.fields.run === r.id),
      canReview: canReview(r),
      submittedBy: name(r.author),
      reviewedBy: name(r.reviewer),
      title: forms[r.kind].title + (cancelled.has(r.id) ? ' · Cancelled' : ''),
      area: forms[r.kind].area,
      fields: {
        ...r.fields,
        ...(r.kind === 'Destination' ? { accountNo: '******' + r.fields.accountNo.slice(-4) } : {}),
        ...(r.fields.assignment
          ? {
              assignment:
                staff.find((x) => x.assignment === r.fields.assignment)?.name ?? 'Inactive',
            }
          : {}),
        ...(r.fields.attempt
          ? {
              attempt:
                rows.find((x) => x.id === r.fields.attempt)?.fields.reference ?? r.fields.attempt,
            }
          : {}),
        ...(r.fields.run ? { run: rows.find((x) => x.id === r.fields.run)?.fields.reference } : {}),
        ...(r.fields.employee
          ? {
              employee:
                employees.find((e) => e.id === r.fields.employee)?.fields.number ??
                r.fields.employee,
            }
          : {}),
        ...(r.fields.login
          ? { login: staff.find((x) => x.id === r.fields.login)?.name ?? 'Inactive' }
          : {}),
        ...(r.fields.supervisor
          ? { supervisor: staff.find((x) => x.id === r.fields.supervisor)?.name ?? 'Inactive' }
          : {}),
      },
    }));
    if (admin) {
      const signals: Data[] = [];
      const matrix = rollout.readiness(rows, hotel.today);
      sheets.push({
        area: 'QR Admin',
        title: 'Department payroll activation · opt-in controls',
        rows: rollout344.gates(rows, matrix, hotel.today),
      });
      sheets.push({ area: 'QR Admin', title: 'Department acceptance matrix', rows: matrix });
      for (const team of new Set(matrix.map((x) => x.serviceTeam))) {
        const count = matrix.filter(
          (x) => x.serviceTeam === team && x.status !== 'Verified',
        ).length;
        if (count)
          signals.push({
            code: 'TRAIN-' + team.toUpperCase().replace(/[^A-Z0-9]+/g, '-'),
            reason: team + ' · ' + count + ' outstanding tests',
          });
      }
      for (const r of launchSteps(rows, hotel.today, staff))
        if (r.next !== 'Complete')
          signals.push({
            code: 'LAUNCH-' + r.step.toUpperCase().replace(/[^A-Z0-9]+/g, '-'),
            reason: r.step + ' · ' + r.next,
          });
      for (const s of sheets) {
        const matches = s.rows.filter((r) =>
          s.title.startsWith('Payroll migration ·')
            ? r.status !== 'Agrees'
            : s.title.startsWith('Duty and punch exceptions')
              ? !['Verified hours', 'Covered'].includes(r.status)
              : [
                  'Investigate with provider',
                  'Outstanding handovers',
                  'Attendance follow-up',
                ].includes(s.title),
        );
        if (matches.length)
          signals.push({
            code: s.title
              .split(' ·')[0]
              .toUpperCase()
              .replace(/[^A-Z0-9]+/g, '-'),
            reason: s.title + ' · ' + matches.length,
          });
      }
      sheets.push({
        area: 'QR Admin',
        title: 'Management follow-up',
        rows: rollout.followUp(rows, hotel.today, signals),
      });
    }
    return {
      plans: pay
        ? repayments(rows).map((x) => ({
            ...x,
            employee: employees.find((e) => e.id === x.employee)?.fields.number,
          }))
        : undefined,
      productivity:
        pay || review
          ? reconciled.flatMap((run) => {
              const period = run.fields.period;
              const base = rows.find(
                (x) => x.kind === 'CostBase' && x.fields.period === period,
              )?.fields;
              if (!base) return [];
              const cost =
                run.lines!.reduce((n, x) => n + amount(x.details.employerCost), 0) +
                rows
                  .filter((x) => x.kind === 'Supplement' && x.fields.period === period)
                  .reduce((n, x) => n + amount(x.fields.employerCost), 0);
              return [
                {
                  period,
                  revenue: base.value,
                  output: base.units,
                  cost: money(cost),
                  costPerUnit: money(Math.round(cost / +base.units)),
                  labourShare: ((100 * cost) / amount(base.value)).toFixed(2) + '%',
                },
              ];
            })
          : undefined,
      setup: setup(rows, hotel.today, rights),
      controls,
      sheets,
      alerts,
      training: admin ? await trainingStatus(tx, p, rows, staff, hotel.today) : undefined,
      today: hotel.today,
      roster:
        policy?.timekeeping === 'Enabled'
          ? rosterReport(rows, hotel.now)
              .filter((d) => teamScope(d) || me?.id === d.employee)
              .map((d) => ({
                ...d,
                employee: employees.find((e) => e.id === d.employee)?.fields.number ?? '',
              }))
              .sort((a, b) => b.arrival.localeCompare(a.arrival))
          : undefined,
      transfers: desk
        ? (
            await tx.$queryRaw<
              (Data & { sealed: string })[]
            >`select employee,gateway,status,monitor,reference,checks::text,to_char(updated at time zone 'UTC','YYYY-MM-DD HH24:MI') as "updatedUTC", sealed from payroll_dispatch where property_id=${p} order by updated desc limit 500`
          ).map(({ sealed, employee, ...t }) => ({
            employee: employees.find((e) => e.id === employee)?.fields.number ?? employee,
            amount: money((JSON.parse(crypto.decrypt(sealed)) as Instruction).minor),
            ...t,
          }))
        : [],
      settlements: desk
        ? reconciled.map((x) => position(x, rows)).sort((a, b) => b.period.localeCompare(a.period))
        : undefined,
      canCertify: certificate,
      records,
      summary,
      trends: summary
        ? rows
            .filter(
              (x) =>
                x.kind === 'Run' &&
                x.lines &&
                rows.some((r) => r.kind === 'Reconcile' && r.fields.run === x.id),
            )
            .sort((a, b) => b.fields.period.localeCompare(a.fields.period))
            .slice(0, 12)
            .map((x) => {
              const lines = x.lines!;
              const total = (key: string) =>
                money(lines.reduce((n, line) => n + amount(line.details[key]), 0));
              const period = x.fields.period;
              const count = (kind: string, key: string) =>
                rows.filter((r) => r.kind === kind && r.fields[key].startsWith(period)).length;
              return {
                period,
                payees: lines.length,
                contracts: count('Contract', 'start'),
                exits: count('Exit', 'day'),
                ...(lines.length >= 5 || pay || review
                  ? {
                      cost: total('employerCost'),
                      overtime: total('overtime'),
                      serviceShare: total('serviceShare'),
                      hours: (
                        lines.reduce((n, l) => n + Number(l.details.approvedMinutes), 0) / 60
                      ).toFixed(1),
                    }
                  : {}),
              };
            })
        : undefined,
      supplements:
        me && rights.self && policy?.statements === 'Enabled' && tools?.offCycle === 'Enabled'
          ? rows
              .filter((r) => r.kind === 'Supplement' && r.fields.employee === me.id)
              .map(({ fields: f }) => ({
                period: f.period,
                purpose: f.purpose,
                gross: f.gross,
                paye: f.paye,
                employeePension: f.employeePension,
                otherDeductions: f.otherDeductions,
                net: f.net,
              }))
          : [],
      audit: auditLog?.map((x) => ({ ...x, actor: name(x.actor) })),
      kiosk: clockAllowed && enabled('Station') ? me?.id : undefined,
      personal: rights.self ? personal() : [],
      clock:
        clockAllowed || current
          ? { arrival: current?.arrival, outlet: current?.outlet, reference: current?.reference }
          : undefined,
      documents:
        me && rights.self && tools?.documents === 'Enabled' && enabled('My workspace')
          ? rows
              .filter(
                (x) =>
                  x.kind === 'SharePage' &&
                  x.fields.employee === me.id &&
                  x.fields.verifiedThrough >= hotel.today &&
                  !rows.some((r) => r.kind === 'Dispose' && r.fields.scanId === x.fields.scanId),
              )
              .map((x) => ({
                id: x.id,
                title:
                  rows.find((d) => d.id === x.fields.scanId)?.fields.documentType ?? 'Document',
                expires: x.fields.verifiedThrough,
              }))
          : [],
      canReadScan: hr && tools?.documents === 'Enabled',
      canExport: (pay || review) && tools?.exports === 'Enabled',
      reminders: hr
        ? employees
            .flatMap((e) => {
              const file = profile(e.id)!.fields;
              const ref = rows.filter((x) => x.fields.employee === e.id);
              const exit = ref.find((x) => x.kind === 'Exit');
              const due = dayOffset(hotel.today, 30);
              const tasks: { number: string; department: string; task: string; date: string }[] =
                [];
              const add = (task: string, date: string) => {
                if (date <= due)
                  tasks.push({ number: e.fields.number, department: file.department, task, date });
              };
              if (exit && !ref.some((x) => x.kind === 'Clearance'))
                add('Complete exit clearance', exit.fields.day);
              if (exit && exit.fields.day < hotel.today) return tasks;
              for (const r of onboarding([e, ...ref], hotel.today, e.id))
                add('Onboarding · ' + r.step, r.deadline);
              if (
                !ref.some(
                  (x) =>
                    x.kind === 'Contract' &&
                    x.fields.start <= hotel.today &&
                    x.fields.end >= hotel.today,
                )
              )
                add('Check employment terms', hotel.today);
              if (!ref.some((x) => x.kind === 'Induction')) add('Complete induction', hotel.today);
              add('Verify profile', file.verifiedThrough);
              const last = new Set<string>();
              for (const { kind, fields: f } of ref) {
                if (
                  kind === 'Incident' &&
                  !ref.some((x) => x.kind === 'CaseAction' && x.fields.caseRef === f.reference)
                )
                  add('Review case ' + f.reference, f.deadline);
                if (kind === 'CaseAction' && !last.has(f.caseRef)) {
                  last.add(f.caseRef);
                  if (f.state !== 'Closed') add('Follow up ' + f.caseRef, f.deadline);
                }
                if (kind === 'Milestone' && !last.has(f.milestone)) {
                  last.add(f.milestone);
                  add(f.milestone, f.verifiedThrough);
                }
                if (kind === 'Contract' && f.start <= hotel.today && f.end >= hotel.today)
                  add('Renew contract', f.end);
                if (['Document', 'Development', 'Induction', 'Benefit'].includes(kind)) {
                  const key = f.documentType || f.activity || f.benefit || kind;
                  if (!last.has(key)) add('Review ' + key, f.verifiedThrough || f.end);
                  last.add(key);
                }
              }
              return tasks;
            })
            .sort((a, b) => a.date.localeCompare(b.date))
        : undefined,
      pilotOnly: !livePayrollEnabled(),
      forms: Object.keys(forms)
        .filter((k) => k !== 'KioskEvent')
        .filter(allowed)
        .map((k) => ({
          kind: k,
          ...forms[k],
          fields: forms[k].keys.map((key) => ({
            ...descriptor(key, k),
            choices: options(k, key),
            ...(!livePayrollEnabled() &&
            ['PayoutPolicy', 'TransferWindow'].includes(k) &&
            key === 'activation'
              ? { options: ['Paused'] }
              : {}),
            ...(!livePayrollEnabled() && k === 'Exchange' && key === 'channel'
              ? { options: ['Ledger', 'Statutory'] }
              : {}),
          })),
        })),
      balances: employees
        .filter((e) => hr || e.id === me?.id)
        .flatMap((e) =>
          ['Annual', 'Sick', 'Maternity', 'Compassionate', 'Unpaid', 'Other'].flatMap((type) => {
            const relevant = rows.filter(
              (x) =>
                ['Balance', 'Leave', 'Accrual'].includes(x.kind) &&
                x.fields.employee === e.id &&
                x.fields.leaveType === type,
            );
            return relevant.length
              ? [
                  {
                    number: e.fields.number,
                    type,
                    days: leaveBalance(relevant, e.id, type) / 100,
                  },
                ]
              : [];
          }),
        ),
    };
  }
  const deciding = input.kind === 'Approve' || input.kind === 'Decline';
  const target = all.find((x) => x.id === input.fields.id);
  if (deciding) {
    permit(target && canReview(target));

    if (input.kind === 'Decline') {
      if (target.kind === 'FilingImage' || target.kind === 'Document' || target.kind === 'Guide')
        await tx.$executeRaw`delete from workforce_scans where property_id=${p} and record_id=${target.id}`;
      await tx.$executeRaw`update workforce_records set decision='Declined',reason=${crypto.encrypt(input.reason)},reviewer=${who},decided=clock_timestamp() where property_id=${p} and id=${target.id}`;
      await audit('Decline ' + target.id);
      return { ok: true };
    }
  } else {
    permit(fromSelf || fromClock || allowed(input.kind));
    requireThat(!all.some((x) => x.id === input.id), 'Already submitted');
  }
  const k = deciding ? target!.kind : input.kind,
    v = deciding ? target!.fields : { ...input.fields };
  requireThat(livePayrollEnabled() || !blockedPayment(k, v), pilotNotice);
  permit(enabled(modules[k]));
  if (deciding && k === 'PersonnelCase' && v.caseType) {
    v.personnelStage = v.caseType;
    delete v.caseType;
  }
  if (k === 'MyContacts') {
    const linked = employees.find((e) => e.fields.login === (deciding ? target!.author : who));
    permit(enabled('Personnel files') && linked && (!deciding || linked.id === v.employee));
    requireThat(
      !all.some(
        (t) =>
          t.kind === 'MyContacts' &&
          !t.decision &&
          t.id !== target?.id &&
          t.fields.employee === linked.id,
      ),
      'Review the existing contact request first',
    );
    if (!deciding) validate(k, v);
    else {
      const contact = { ...v };
      delete contact.employee;
      validate(k, contact);
    }
    if (!deciding) v.employee = linked.id;
  }
  // Legacy requests are correspondence only. Only a Leave ledger approval debits credits.
  if (deciding && k === 'Request' && v.requestType === 'Leave') {
    requireThat(policy?.leave === 'Enabled', 'Leave requests are disabled');
  } else if (
    (k === 'Exchange' ||
      k === 'Swap' ||
      ['Disburse', 'Liquidity', 'ExtraTransfer', 'ReplaceTransfer'].includes(k)) &&
    deciding
  ) {
    const copy = { ...v };
    delete copy.digest;
    delete copy.pair;
    delete copy.available;
    delete copy.sampled;
    delete copy.merchant;
    validate(k, copy);
  } else if (k === 'StaffPurchase') {
    const employee = employees.find((e) => e.id === v.employee);
    permit(employee && eligibleBuyer(employee) && employee.fields.login !== who);
    if (deciding) {
      const { orderId: __, revision: ___, ...original } = v;
      validate(k, original);
    } else validate(k, v);
    const bill = await purchaseOrder(tx, p, v);
    permit(deciding || managesCredit(bill.outletId));
    Object.assign(v, {
      employee: employee.id,
      orderNumber: bill.number,
      orderId: bill.id,
      revision: String(bill.financialRevision),
    });
    requireThat(
      v.period >=
        new Intl.DateTimeFormat('sv-SE', { timeZone: hotel.tz }).format(bill.placedAt).slice(0, 7),
      'Select a payroll month on or after the purchase',
    );
    checkLimit(
      all.filter((r) => !released.has(r.id)),
      v,
      deciding ? target!.id : undefined,
    );
    if (deciding)
      await tx.auditLog.create({
        data: {
          propertyId: p,
          actorId: who,
          actorType: 'staff',
          action: 'staff.purchase.assigned',
          targetType: 'order',
          targetId: bill.id,
          after: {
            purchase: deciding ? target!.id : input.id,
            login: employee.fields.login,
            period: v.period,
          },
        },
      });
  } else if (k === 'ReleasePurchase') {
    if (deciding) {
      const { referenceId: _, ...original } = v;
      validate(k, original);
    } else validate(k, v);
    const charge = rows.find(
      (r) =>
        r.kind === 'StaffPurchase' && r.fields.orderNumber === v.orderNumber.trim().toUpperCase(),
    );
    requireThat(
      charge && (!deciding || v.referenceId === charge.id),
      'Select a current approved staff purchase',
    );
    requireThat(
      !rows.some((r) => r.kind === 'Run' && r.fields.period === charge.fields.period),
      'Purchase already included in approved payroll',
    );
    permit(who !== charge.author && (!deciding || target!.author !== who));
    v.referenceId = charge.id;
    if (!deciding)
      permit(
        managesCredit(
          (await tx.order.findUniqueOrThrow({ where: { id: charge.fields.orderId } })).outletId,
        ),
      );
    if (deciding)
      await tx.auditLog.create({
        data: {
          propertyId: p,
          actorId: who,
          actorType: 'staff',
          action: 'staff.purchase.released',
          targetType: 'order',
          targetId: charge.fields.orderId,
          after: { purchase: charge.id },
        },
      });
  } else if (k !== 'MyContacts') validate(k, v);
  if (k === 'PurchaseLimit' || k === 'StaffPurchase') {
    permit(
      policy?.benefits === 'Enabled' && policy.preview === 'Enabled' && hotel.currency === 'NGN',
    );
    requireThat(
      employees.some(
        (e) =>
          e.id === v.employee &&
          e.fields.login &&
          !['Agency', 'Contractor'].includes(e.fields.employment),
      ),
      'Choose an employee with a linked login',
    );
    requireThat(
      !rows.some((r) => r.kind === 'Run' && r.fields.period === v.period),
      'Payroll already approved for this period',
    );
  }
  if (k === 'Rehearsal') {
    permit(desk);
    dryRun(v);
  }
  if (k === 'ModuleSwitch' && v.featureName === 'Station' && v.activation === 'Paused')
    requireThat(
      !rows.some(
        (r, i) =>
          r.kind === 'ClockRule' &&
          r.fields.activation === 'Live' &&
          !rows
            .slice(0, i)
            .some((s) => s.kind === 'ClockRule' && s.fields.outlet === r.fields.outlet),
      ),
      'Disable mandatory station checks before pausing stations',
    );
  if (k === 'ClockModel') {
    requireThat(
      rows.some((x) => x.kind === 'ClockDevice' && x.fields.deviceCode === v.deviceCode),
      'Register this terminal first',
    );
  }
  if (k === 'FileProvider') {
    mapping(v.instructions);
    requireThat(/^[a-zA-Z0-9_-]{1,40}$/.test(v.employerCode), 'Verify employer code');
  }
  if (k === 'GatewayTest') {
    const tests = v.instructions.split(/\r?\n/).map((x) => x.trim());
    requireThat(
      v.vault === profileKey(v.gateway) &&
        v.verifiedThrough >= hotel.today &&
        tests.length === 5 &&
        new Set(tests).size === 5 &&
        tests.every((x) => x.length >= 4),
      'Check merchant, expiry and five different provider test references',
    );
  }
  if (k === 'ParallelCheck') {
    const run = reconciled.find((x) => x.id === v.run);
    requireThat(run?.lines, 'Choose a reconciled run');
    comparison(run.lines, v.providerLines, true);
  }
  if (k === 'PortalReceipt') {
    const previous = rows.find((x) => x.kind === k && x.fields.calendar === v.calendar);
    requireThat(
      v.day <= hotel.today &&
        rows.some((x) => x.kind === 'Calendar' && x.id === v.calendar) &&
        !rows.some((x) => x.kind === 'Filing' && x.fields.calendar === v.calendar) &&
        (!previous ||
          (previous.fields.day <= v.day &&
            previous.fields.response !== 'Accepted' &&
            (previous.fields.response === 'Submitted'
              ? v.response !== 'Submitted'
              : v.response === 'Submitted'))) &&
        (previous || v.response === 'Submitted') &&
        !rows.some(
          (x) =>
            x.kind === k && x.fields.reference === v.reference && x.fields.calendar !== v.calendar,
        ),
      'Check obligation, receipt, date and submission sequence',
    );
  }
  if (k === 'Custody') {
    const item = rows.find(
      (r) => r.kind === k && r.fields.assetTag.toLowerCase() === v.assetTag.toLowerCase(),
    )?.fields;
    requireThat(
      v.day <= hotel.today &&
        (!item || (item.day <= v.day && item.assetType === v.assetType)) &&
        (v.movement === 'Return'
          ? item?.movement === 'Issue' && item.employee === v.employee
          : item?.movement !== 'Issue'),
      'Check owner, date and current custody',
    );
  }
  if (k === 'Fitness' || k === 'Succession')
    requireThat(
      v.verifiedThrough >= hotel.today && (!v.day || v.day <= hotel.today),
      'Check review dates',
    );
  if (k === 'Signature')
    requireThat(
      v.day <= hotel.today &&
        rows.some(
          (r) =>
            r.kind === 'Letter' &&
            r.fields.reference === v.letterRef &&
            r.fields.recipient === v.signer,
        ) &&
        !rows.some((r) => r.kind === k && r.fields.letterRef === v.letterRef),
      'Check existing signature, letter and signer',
    );
  if (k === 'PensionRoute' || k === 'PensionCode')
    requireThat(
      /^[a-zA-Z0-9_-]{1,40}$/.test(v.employerCode || v.pfaCode),
      'Check employer or PFA code',
    );
  if (k === 'SchemeId')
    requireThat(
      !rows.some(
        (r) =>
          r.kind === k &&
          r.fields.fund === v.fund &&
          (r.fields.employee === v.employee
            ? r.fields.start === v.start
            : r.fields.memberId === v.memberId),
      ),
      'Duplicate scheme ID or date',
    );

  if (k === 'Guide') {
    requireThat(
      (v.audience === 'All' || staff.some((x) => x.role === v.audience)) &&
        (v.learning === 'Optional' || v.deadline >= hotel.today),
      'Check role and training deadline',
    );
    requireThat(
      v.video === 'None' ||
        /^https:\/\/(?:www\.youtube\.com\/watch\?v=[\w-]{11}|youtu\.be\/[\w-]{11}|vimeo\.com\/\d+)$/.test(
          v.video,
        ),
      'Use a supported training link or None',
    );
    requireThat(
      v.instructions.length <= 2000 &&
        v.title.length <= 60 &&
        v.topic.length <= 60 &&
        /^[\x20-\x7e\r\n]+$/.test(v.title + v.introduction + v.instructions),
      'Use plain English text, title up to 60 characters and steps up to 2000 characters',
    );
    requireThat(deciding || input.scan, 'Upload a redacted screenshot');
  }
  if (k === 'Withdraw')
    requireThat(
      rows.find((x) => ['Guide', 'Withdraw'].includes(x.kind) && x.fields.code === v.code)?.kind ===
        'Guide',
      'Select a published code',
    );

  if (k === 'Merchant') {
    requireThat(
      rows.find((r) => r.kind === 'PayoutPolicy' && r.fields.gateway === v.gateway)?.fields
        .activation !== 'Live',
      'Pause before rotating credentials',
    );
    credentials(p, v.gateway, v.vault);
  }
  if (k === 'WalletProof')
    requireThat(desk && v.day === hotel.today && amount(v.value) >= 0, 'Verify current balance');
  if (k === 'Liquidity') {
    permit(desk);
    if (!deciding) {
      v.merchant = profileKey(v.gateway);
      v.available = money(await balance(p, v.gateway, v.merchant));
      v.sampled = new Date().toISOString();
    }
  }
  if (k === 'PayoutPolicy' && v.activation === 'Live') {
    requireThat(certified(v.gateway), 'Approve gateway test evidence first');
    requireThat(
      admin && amount(v.value) > 0 && v.verifiedThrough >= hotel.today,
      'Verify the payout limit and expiry',
    );
    credentials(p, v.gateway, profileKey(v.gateway));
  }
  if (k === 'Destination') {
    const bank = rows.find((r) => r.kind === 'Bank' && r.fields.employee === v.employee);
    requireThat(
      desk &&
        bank &&
        /^\d{10}$/.test(v.accountNo) &&
        /^\d{3,12}$/.test(v.bankCode) &&
        v.accountNo.endsWith(bank.fields.lastFour) &&
        bank.fields.verifiedThrough >= hotel.today &&
        v.verifiedThrough >= hotel.today,
      'Verify bank record, digits and expiry',
    );
  }
  const liveRun = rows.some((r) => r.kind === 'Disburse' && r.fields.run === v.run);
  if (k === 'Payment' || (k === 'Exchange' && v.channel === 'Bank'))
    requireThat(!liveRun, 'Live transfers already authorised');
  if (k === 'Remittance' && liveRun && deciding)
    await posting(tx, p, target!.id, v.reference, v.creditor + ' payable', 'Bank', amount(v.value));
  if (['TransferFees', 'TransferCase'].includes(k)) {
    permit(desk);
    const [x] = await tx.$queryRaw<
      { status: string; monitor: string; sealed: string }[]
    >`select status,monitor,sealed from payroll_dispatch where property_id=${p} and reference=${v.original}`;
    requireThat(x, 'Unknown transfer');
    if (k === 'TransferFees') {
      const fees = amount(v.fee) + amount(v.taxAmount);
      requireThat(
        x.status === 'cleared' &&
          amount(v.value) === (JSON.parse(crypto.decrypt(x.sealed)) as Instruction).minor + fees &&
          !rows.some((r) => r.kind === k && r.fields.original === v.original),
        'Verify total debit and prior fees',
      );
      if (target && fees) await posting(tx, p, target.id, v.reference, 'Bank fees', 'Bank', fees);
    } else if (v.finding !== 'Investigating') {
      requireThat(
        x.monitor === 'disputed' && x.status === 'cleared',
        'Only independently checked disputes can be resolved',
      );
      if (target) {
        if (v.finding === 'Confirmed reversal')
          await posting(
            tx,
            p,
            target.id,
            v.reference,
            'Bank',
            'Salary payable',
            (JSON.parse(crypto.decrypt(x.sealed)) as Instruction).minor,
          );
        await tx.$executeRaw`update payroll_dispatch set monitor=${v.finding === 'Confirmed reversal' ? 'reversed' : 'verified'} where property_id=${p} and reference=${v.original}`;
      }
    } else requireThat(v.deadline >= hotel.today, 'Select a current investigation deadline');
  }
  if (k === 'PayrollClose' || k === 'Statement') {
    const held = await tx.$queryRaw<
      unknown[]
    >`select from payroll_dispatch where property_id=${p} and run=${v.run} and monitor in ('reversed','disputed')`;
    requireThat(!held.length, 'Resolve the transfer dispute before settlement');
  }
  if (['Disburse', 'ReplaceTransfer', 'ExtraTransfer'].includes(k)) {
    const [old] =
      k === 'ReplaceTransfer'
        ? await tx.$queryRaw<
            { employee: string; run: string; sealed: string }[]
          >`select employee,run,sealed from payroll_dispatch d where property_id=${p} and reference=${v.original} and status='rejected' and not exists(select from payroll_dispatch where replaces=d.reference)`
        : [];
    if (k === 'ReplaceTransfer')
      requireThat(old, 'Only a final rejection without a successor can be replaced');
    const id = old?.run ?? v.supplement ?? v.run;
    const extra = rows.find((r) => r.id === id && r.kind === 'Supplement');
    if (k === 'ExtraTransfer')
      requireThat(extra && tools?.offCycle === 'Enabled', 'Select approved off-cycle review');
    const run = extra
      ? {
          ...extra,
          lines: [
            {
              employee: extra.fields.employee,
              number: extra.fields.reference,
              details: {
                ...extra.fields,
                nhf: '0',
                health: '0',
                employerHealth: '0',
                nsitf: '0',
                itf: '0',
                employerPension: '0',
                recovery: '0',
              },
            },
          ],
        }
      : reconciled.find((r) => r.id === id);

    const policy = rows.find((r) => r.kind === 'PayoutPolicy' && r.fields.gateway === v.gateway);
    requireThat(certified(v.gateway), 'Renew the merchant test evidence');
    if (k === 'Disburse') {
      const releaseRule = rows.find((x) => x.kind === 'ReleaseRule');
      if (
        run &&
        !extra &&
        releaseRule?.fields.ruleState === 'Enabled' &&
        ops.variance(reconciled.concat(releaseRule), run).some((x) => x.review !== 'Within limits')
      )
        requireThat(
          rows.some(
            (x) =>
              x.kind === 'VarianceSignoff' &&
              x.fields.run === id &&
              x.created > releaseRule.created,
          ),
          'Certify payroll exceptions before dispatch',
        );
      const baseline = rows.find((x) => x.kind === 'ParallelCheck' && x.fields.run === id);
      requireThat(
        run?.lines &&
          baseline &&
          comparison(run.lines, baseline.fields.providerLines).every(
            (x) => x.result === 'Matched',
          ) &&
          !all.some((x) => x.kind === 'ParallelCheck' && x.fields.run === id && !x.decision),
        'Resolve all parallel payroll differences before release',
      );
    }
    const ready = rows.find((r) => r.kind === 'Readiness');
    requireThat(
      desk &&
        run?.lines &&
        hotel.currency === 'NGN' &&
        policy?.fields.activation === 'Live' &&
        policy.fields.verifiedThrough >= hotel.today &&
        ready &&
        ready.fields.day === hotel.today &&
        !controlGaps.length &&
        consecutive,
      'Live approval, current independent readiness review and reconciled NGN payroll required',
    );
    requireThat(
      !all.some(
        (r) =>
          r.id !== target?.id &&
          r.decision !== 'Declined' &&
          !old &&
          (r.fields.run === id || r.fields.supplement === id) &&
          (['ExtraTransfer', 'Disburse', 'Payment', 'PayrollClose', 'Remittance'].includes(
            r.kind,
          ) ||
            (r.kind === 'Exchange' && r.fields.channel === 'Bank')),
      ),
      'Run already in settlement',
    );
    const c = credentials(p, v.gateway, profileKey(v.gateway));
    const board = position(run, rows);
    requireThat(
      amount(v.net) > 0 &&
        amount(v.net) ===
          (old
            ? (JSON.parse(crypto.decrypt(old.sealed)) as Instruction).minor
            : amount(board.net)) &&
        amount(v.net) <= amount(policy.fields.value),
      'Verify net and batch limit',
    );
    const batchAccounts = new Set<string>();
    const instructions = run.lines
      .filter((l) => amount(l.details.net) > 0 && (!old || old.employee === l.employee))
      .map((l) => {
        const bank = rows.find((r) => r.kind === 'Bank' && r.fields.employee === l.employee);
        const d = rows.find(
          (r) =>
            r.kind === 'Destination' &&
            r.fields.employee === l.employee &&
            r.fields.gateway === v.gateway,
        );
        requireThat(
          bank &&
            d &&
            bank.fields.verifiedThrough >= hotel.today &&
            d.fields.verifiedThrough >= hotel.today &&
            d.fields.accountNo.endsWith(bank.fields.lastFour) &&
            amount(l.details.net) <= c.limitMinor,
          'Review payout destination and per-transfer limit for ' + l.number,
        );
        const account = JSON.stringify([d.fields.bankCode, d.fields.accountNo]);
        requireThat(
          !batchAccounts.has(account),
          'Multiple salaries target the same bank account. Review payout destinations.',
        );
        batchAccounts.add(account);
        const i = {
          bank: d.fields.bankCode,
          number: d.fields.accountNo,
          holder: d.fields.holder,
          minor: amount(l.details.net),
          gateway: v.gateway,
          reference:
            'pay-' +
            digest(Buffer.from(JSON.stringify([p, id, l.employee, v.original]))).slice(0, 32),
          policy: policy.id,
          vault: profileKey(v.gateway),
          destination: d.id,
          verification: bank.id,
        };
        return { employee: l.employee, i };
      });
    requireThat(
      instructions.length && instructions.reduce((n, x) => n + x.i.minor, 0) === amount(v.net),
      'Payment instructions differ',
    );
    const hash = digest(Buffer.from(JSON.stringify(instructions)));
    if (!target) v.digest = hash;
    else {
      requireThat(v.digest === hash, 'Payout instructions changed');
      for (const { employee, i } of instructions)
        await tx.$executeRaw`insert into payroll_dispatch(property_id,employee,run,batch,reference,gateway,sealed,replaces) values(${p},${employee},${id},${target.id},${i.reference},${v.gateway},${crypto.encrypt(JSON.stringify(i))},${v.original ?? null})`;
      const liabilities = [...board.liabilities, { creditor: 'Salary', due: board.net }];
      if (extra)
        liabilities.push({
          creditor: 'Other payroll',
          due: money(
            amount(board.cost) - amount(extra.fields.gross) + amount(extra.fields.otherDeductions),
          ),
        });
      requireThat(
        liabilities.reduce((n, x) => n + amount(x.due), 0) === amount(board.cost),
        'Unbalanced payroll',
      );
      if (!old) {
        const outlets = await tx.outlet.findMany({
          where: { propertyId: p },
          select: { id: true, nameI18n: true },
        });
        for (const [index, line] of run.lines.entries()) {
          const month = run.fields.period || extra?.fields.period || hotel.today.slice(0, 7);
          const contract = rows
            .filter(
              (r) =>
                ['Contract', 'Assignment'].includes(r.kind) &&
                r.fields.employee === line.employee &&
                r.fields.start.slice(0, 7) <= month &&
                r.fields.end.slice(0, 7) >= month,
            )
            .sort((a, b) => b.fields.start.localeCompare(a.fields.start))[0]?.fields;
          const unit =
            outlets.find(
              (o) => o.id === contract?.outlet || (o.nameI18n as Data)?.en === contract?.outlet,
            )?.id || 'shared';
          const part = position({ ...run, lines: [line] }, rows);
          for (const x of extra
            ? liabilities
            : [...part.liabilities, { creditor: 'Salary', due: part.net }])
            if (amount(x.due))
              await posting(
                tx,
                p,
                target.id + '/' + index + '/' + x.creditor,
                v.reference,
                'Payroll expense',
                x.creditor + ' payable',
                amount(x.due),
                unit,
              );
        }
      }
    }
  }

  if (k === 'Assurance') requireThat(v.verifiedThrough >= hotel.today, 'Expired evidence');
  if (k === 'Readiness')
    requireThat(
      desk &&
        v.day === hotel.today &&
        consecutive &&
        !controlGaps.length &&
        !alerts.some(
          (x) =>
            x.status.startsWith('Do not retry') ||
            x.status.startsWith('Expired') ||
            (x.status.startsWith('Evidence due ') && x.status.slice(-10) < hotel.today),
        ),
      'Resolve overdue controls and complete two independently closed cycles',
    );
  if (k === 'Retention')
    requireThat(
      Number.isInteger(+v.units) && +v.units > 0 && +v.units <= 36500,
      'Check retention days',
    );
  if (k === 'Dispose') {
    const rule = rows.find((x) => x.kind === 'Retention')?.fields;
    const doc = rows.find((x) => x.kind === 'Document' && x.id === v.scanId);
    requireThat(
      rule?.hold === 'Released' &&
        !all.some((x) => x.kind === 'Retention' && !x.decision && x.fields.hold === 'Hold') &&
        doc &&
        dayOffset(doc.fields.verifiedThrough, +rule.units) < hotel.today &&
        dayOffset(doc.created.toISOString().slice(0, 10), +rule.units) < hotel.today &&
        !rows.some((x) => x.kind === 'Dispose' && x.fields.scanId === v.scanId),
      'Check retention policy, age and holds',
    );
    if (deciding)
      requireThat(
        (await tx.$executeRaw`delete from workforce_scans where property_id=${p} and record_id=${doc.id}`) ===
          1,
        'Missing scan',
      );
  }

  if (k === 'ExchangePolicy')
    requireThat(
      [v.bankPartner, v.ledgerPartner, v.authorityPartner, ...v.accounts.split(',')].every((s) =>
        /^[A-Za-z0-9][A-Za-z0-9 ._-]*$/.test(s),
      ) && v.accounts.split(',').length === 10,
      'Check provider names and ten account codes',
    );
  if (k === 'Exchange') {
    requireThat(
      /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(v.reference) &&
        !rows.some(
          (x) =>
            x.kind === 'Exchange' &&
            (x.fields.reference === v.reference ||
              (x.fields.run === v.run &&
                x.fields.channel === v.channel &&
                !rows.some(
                  (t) =>
                    t.kind === 'Receipt' &&
                    t.fields.batchRef === x.fields.reference &&
                    t.fields.processorResult === 'Rejected',
                ))),
        ),
      'Use a unique batch code and resolve existing batches',
    );
    const hash = digest(fileFor(v));
    if (deciding) requireThat(hash === v.digest, 'Batch changed');
    else v.digest = hash;
  }
  if (k === 'Receipt') {
    permit(desk && exchange?.exchange === 'Enabled' && tools?.exports === 'Enabled');
    requireThat(
      rows.some((x) => x.kind === 'Exchange' && x.fields.reference === v.batchRef) &&
        !rows.some(
          (x) =>
            x.kind === 'Receipt' &&
            (x.fields.reference === v.reference || x.fields.batchRef === v.batchRef),
        ),
      'Check batch and receipt references',
    );
  }

  if (k === 'SettlementPolicy')
    requireThat(
      v.settlementDesk === 'Enabled' || v.certificates === 'Disabled',
      'Enable the desk before certificates',
    );
  if (settlementKinds.includes(k)) {
    permit(desk);
    checkSettlement(k, v, rows, all, deciding ? target!.id : input.id, hotel.today);
  }
  if (k === 'Payment' || settlementKinds.includes(k)) {
    requireThat(
      !rows.some(
        (x) =>
          (settlementKinds.includes(x.kind) || x.kind === 'Payment') &&
          x.fields.reference.toLowerCase() === v.reference.toLowerCase(),
      ),
      'Duplicate settlement reference',
    );
    requireThat(
      !rows.some((x) => x.kind === 'PayrollClose' && x.fields.run === v.run),
      'Settlement already closed',
    );
  }
  if (k === 'Document' || k === 'Correction')
    requireThat(
      tools?.[k === 'Document' ? 'documents' : 'corrections'] === 'Enabled',
      'Disabled by QR Admin',
    );
  if (k === 'Document' && !deciding) requireThat(input.scan, 'Attach the document page');
  if (k === 'Document' && deciding) {
    const [page] = await tx.$queryRaw<
      { record_id: string }[]
    >`select record_id from workforce_scans where property_id=${p} and record_id=${target!.id}`;
    requireThat(page, 'Missing document page');
  }
  requireThat(!gates[k] || policy?.[gates[k]] === 'Enabled', 'Disabled by policy');
  if (k === 'Duty') permit(teamScope(v));
  if (k === 'DutyPay') {
    requireThat(
      !rows.some((r) => r.kind === k && r.fields.outlet === v.outlet && r.fields.start === v.start),
      'A rate already starts on this day',
    );
    requireThat(
      !reconciled.some((r) => r.fields.period >= v.start.slice(0, 7)),
      'Choose an open period',
    );
  }
  if (rosterKinds.includes(k)) rotaCheck(k, v, rows, hotel.now);
  if (k === 'Swap') {
    const changes = exchangeDuties(v, rows, hotel.now);
    const pair = changes.map((x) => x.employee).join(',');
    requireThat(
      !changes.some(
        (x) =>
          x.employee === me?.id ||
          (employees.find((e) => e.id === x.employee)?.fields.login === target?.author && target),
      ),
      'Use independent roster staff',
    );
    requireThat(
      !rows.some((x) => x.kind === 'Swap' && x.fields.reference === v.reference),
      'Duplicate swap',
    );
    if (deciding) {
      requireThat(v.pair === pair, 'Staffing changed since submission');
      for (const change of changes) {
        const sealed = crypto.encrypt(
          JSON.stringify({ fields: change, reason: 'Swap ' + target!.id }),
        );
        await tx.$executeRaw`insert into workforce_records(property_id,id,author,kind,sealed,decision,reviewer,decided) values(${p},gen_random_uuid()::text,${target!.author},'Cover',${sealed},'Approved',${who},clock_timestamp())`;
      }
    } else v.pair = pair;
  }
  if (k === 'ClockDevice')
    requireThat(
      [v.deviceCode, v.outlet].every((x) => /^[a-zA-Z0-9_-]{1,40}$/.test(x)),
      'Check device and outlet codes',
    );
  if (k === 'AttendanceCase')
    requireThat(
      hr &&
        rosterReport(rows, hotel.now).some(
          (d) => d.duty === v.dutyRef && d.employee !== me?.id && d.arrival <= hotel.now,
        ),
      'Check duty and independent reviewer',
    );
  if (k === 'PunchFile') {
    permit(hr);
    const times: Data[] = [];
    for (const line of v.providerLines.split(/\r?\n/)) {
      const parts = line.split(',').map((x) => x.trim());
      const [number, arrival, departure, breakMinutes, outlet, reference] = parts;
      if (target?.author.startsWith('clock/')) {
        const clock = rows.find(
          (r) => r.kind === 'ClockDevice' && r.fields.deviceCode === target!.author.slice(6),
        );
        permit(clock?.fields.activation === 'Live' && clock.fields.outlet === outlet);
      }
      const employee = employees.find((e) => e.fields.number === number);
      requireThat(
        parts.length === 6 &&
          employee &&
          employee.id !== me?.id &&
          (!target || employee.fields.login !== target.author) &&
          departure <= hotel.now,
        'Check event, staff and local timestamps',
      );
      const t = { employee: employee.id, arrival, departure, breakMinutes, outlet, reference };
      validate('Time', t);
      interval(t);
      const own = rows.filter((x) => x.fields.employee === employee.id);
      requireThat(
        own.some(
          (x) =>
            x.kind === 'Contract' &&
            arrival >= x.fields.start &&
            departure <= dayOffset(x.fields.end, 1) + 'T00:00',
        ) && !own.some((x) => x.kind === 'Exit' && x.fields.day < departure.slice(0, 10)),
        'Outside employment',
      );
      requireThat(
        !rows.some((x) => x.kind === 'Run' && x.fields.period === arrival.slice(0, 7)) &&
          !own.some(
            (x) =>
              x.kind === 'Leave' &&
              arrival < dayOffset(x.fields.end, 1) &&
              departure > x.fields.start + 'T00:00',
          ) &&
          ![...times, ...rows.filter((x) => x.kind === 'Time').map((x) => x.fields)].some(
            (x) =>
              x.reference === reference ||
              (x.employee === t.employee && arrival < x.departure && departure > x.arrival),
          ),
        'Duplicate event, overlap or locked payroll',
      );
      times.push(t);
    }
    if (deciding)
      for (const t of times) {
        const sealed = crypto.encrypt(
          JSON.stringify({ fields: t, reason: 'Attendance import ' + target!.id }),
        );
        await tx.$executeRaw`insert into workforce_records(property_id,id,author,kind,sealed,decision,reviewer,decided) values(${p},gen_random_uuid()::text,${target!.author},'Time',${sealed},'Approved',${who},clock_timestamp())`;
      }
  }

  career(k, v, rows, hotel.today);
  if (k === 'Departure') {
    requireThat(v.day === hotel.today || (deciding && v.day <= hotel.today), 'Use the hotel date');
    await revokeAtExit(tx, p, v.employee, rows, hotel.today, who, target?.author ?? who, deciding);
  }
  if (k === 'Employee' || k === 'Profile') {
    let supervisor: string | undefined = v.supervisor;
    const seen = new Set([v.login || employees.find((x) => x.id === v.employee)?.fields.login]);
    while (supervisor) {
      requireThat(!seen.has(supervisor), 'Supervisor cycle');
      seen.add(supervisor);
      const next = employees.find((x) => x.fields.login === supervisor);
      if (!next) break;
      supervisor = profile(next.id)?.fields.supervisor;
    }
  }
  const same = rows.filter((x) => x.kind === k).map((x) => x.fields);
  const unique = (...keys: string[]) =>
    requireThat(
      !same.some((x) => keys.every((key) => x[key] === v[key])),
      'An approved entry already exists for this selection',
    );
  if (v.employee)
    requireThat(
      employees.some((x) => x.id === v.employee),
      'Unknown employee',
    );
  if (k === 'ActionCase') {
    unique('reference');
    requireThat(
      /^[A-Z0-9._-]{2,80}$/.test(v.issueCode) &&
        v.day <= hotel.today &&
        v.deadline >= v.day &&
        v.milestoneStatus !== 'Waived' &&
        v.outcomeNote.trim().length >= 8,
      'Use a valid issue code, update date, deadline and action details',
    );
  }
  if (['YearOpening', 'YearCheck', 'BenefitValue', 'RecoveryLimit'].includes(k)) {
    requireThat(
      policy?.preview === 'Enabled' && hotel.currency === 'NGN',
      'Enable NGN payroll previews',
    );
    unique('reference');
    if (v.employee)
      requireThat(
        !employees.some(
          (e) => e.id === v.employee && ['Agency', 'Contractor'].includes(e.fields.employment),
        ),
        'Choose an employee on direct payroll',
      );
    if (k === 'YearOpening') verifyOpening(k, v, rows, hotel.today);
    if (k === 'YearCheck') {
      verifyProviderTotals(v);
      const number = employees.find((e) => e.id === v.employee)!.fields.number;
      requireThat(
        yearControls(rows, reconciled).totals.some(
          (t) => t.number === number && t.through === v.period,
        ),
        'Use the latest available year-to-date period',
      );
    }
    if (k === 'RecoveryLimit') {
      requireThat(
        v.start.endsWith('-01') &&
          dayOffset(v.end, 1).endsWith('-01') &&
          amount(v.percent) <= 10000,
        'Use whole months and 0 to 100 percent',
      );
      requireThat(
        !same.some(
          (x) => x.recoveryClass === v.recoveryClass && x.start <= v.end && x.end >= v.start,
        ),
        'Overlapping deduction policy',
      );
      requireThat(
        !reconciled.some(
          (x) => x.fields.period >= v.start.slice(0, 7) && x.fields.period <= v.end.slice(0, 7),
        ),
        'Choose unreconciled months',
      );
    }
    if (k === 'BenefitValue') {
      unique('employee', 'benefit', 'period');
      requireThat(
        amount(v.value) > 0 &&
          rows.some(
            (r) =>
              r.kind === 'Benefit' &&
              r.fields.employee === v.employee &&
              r.fields.benefit === v.benefit &&
              r.fields.start.slice(0, 7) <= v.period &&
              r.fields.end.slice(0, 7) >= v.period,
          ),
        'Confirm enrolment and positive value',
      );
      requireThat(!reconciled.some((x) => x.fields.period === v.period), 'Use an open pay month');
    }
  }
  if (k === 'OpeningTrial') {
    requireThat(policy?.preview === 'Enabled', 'Enable payroll previews');
    rollout.openingTrial(v);
    unique('reference');
  }
  if (k === 'PersonnelCase') ops.caseCheck(rows, v);
  if (k === 'ReleaseRule')
    requireThat(
      +v.budget > 0 && +v.percent > 0 && +v.percent <= 100,
      'Set positive limits up to 100 percent',
    );
  if (k === 'VarianceSignoff')
    requireThat(
      v.outcomeNote.trim().length >= 10 &&
        reconciled.some((x) => x.id === v.run && (!deciding || x.author !== who)),
      'Review the reconciled run independently and explain the differences',
    );
  if (k === 'CoveragePlan') ops.planCheck(v);
  if (k === 'Incident') unique('reference');
  if (k === 'FilingLayout') {
    unique('reference');
    requireThat(
      v.instructions.trim().length > 0 && v.heading.trim().length > 0,
      'Add filing instructions',
    );
  }
  if (k === 'Acceptance' || k === 'DepartmentTrial') {
    unique('reference');
    requireThat(
      v.day <= hotel.today && v.verifiedThrough >= v.day && v.milestoneStatus !== 'Waived',
      'Provide current dated rehearsal evidence',
    );
  }

  if (k === 'PayMapping') {
    unique('payAccount', 'start');
    requireThat(
      v.start.endsWith('-01') && /^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/.test(v.code),
      'Use the first day of the month and a valid account code',
    );
  }
  if (k === 'LedgerCheck') {
    unique('reference');
    requireThat(
      amount(v.net) <= amount(v.employerCost) &&
        reconciled.some((x) => x.fields.period === v.period),
      'Check expense and reconcile the payroll first',
    );
  }
  if (k === 'DepartmentResult') {
    requireThat(
      departmentMetrics[v.serviceTeam]?.includes(v.serviceMetric),
      'Use a metric for this department',
    );
    unique('serviceTeam', 'period', 'outlet', 'serviceMetric');
  }

  if (k === 'ParallelSignoff') {
    unique('reference');
    requireThat(
      v.day <= hotel.today &&
        comparePeriod(rows).some((s) => s.period === v.period && s.next === 'Complete') &&
        !rows.some(
          (x) =>
            ['Run', 'ParallelLedger'].includes(x.kind) &&
            x.fields.period === v.period &&
            [who, target?.author].includes(x.author),
        ),
      'Use independent reviewers and resolve all parallel differences first',
    );
  }
  if (k === 'DutyPreference') {
    unique('reference');
    requireThat(v.end >= v.start, 'Check preference dates');
  }
  if (k === 'FileReview' && v.fileSection === 'Complete personnel dossier') {
    const missing = [
      'Identification',
      'Guarantor checks',
      'Reference checks',
      'Emergency contacts',
      'Medical fitness',
    ].filter((section) => {
      const e = rows.find(
        (r) =>
          r.kind === 'FileReview' &&
          r.fields.employee === v.employee &&
          r.fields.fileSection === section,
      );
      return !e || e.fields.verifiedThrough < v.verifiedThrough || e.fields.day > v.day;
    });
    requireThat(
      !missing.length && v.verifiedThrough >= hotel.today,
      'Complete current reviews before certification · ' + missing.join(', '),
    );
  }
  if (k === 'FileReview') {
    unique('employee', 'fileSection', 'day', 'reference');
    requireThat(
      v.day <= hotel.today && v.verifiedThrough >= v.day,
      'Check the review and renewal dates',
    );
  }
  if (k === 'ReadinessGate') {
    unique('reference');
    requireThat(v.day <= hotel.today && v.verifiedThrough >= hotel.today, 'Use current evidence');
    if (v.activation === 'Live')
      requireThat(
        rollout344.gates(
          [{ kind: k, id: 'preview', fields: v }],
          rollout.readiness(rows, hotel.today),
          hotel.today,
        )[0].status === 'Live',
        'Complete all department trials first',
      );
  }
  if (k === 'LaunchStep' || k === 'LaunchControl') {
    unique('reference');
    if (k === 'LaunchControl' && v.activation === 'Live')
      requireThat(
        v.verifiedThrough >= hotel.today &&
          launchSteps(rows, hotel.today, staff).every((s) => s.next === 'Complete'),
        'Complete the setup centre before activation',
      );
  }
  if (k === 'Reconcile') {
    requireThat(
      rollout344
        .gates(rows, rollout.readiness(rows, hotel.today), hotel.today)
        .every((g) => g.status === 'Live'),
      'Department payroll activation paused or evidence expired',
    );
    const gate = rows.find((r) => r.kind === 'LaunchControl')?.fields;
    if (gate)
      requireThat(
        gate.activation === 'Live' &&
          gate.verifiedThrough >= hotel.today &&
          launchSteps(rows, hotel.today, staff).every((s) => s.next === 'Complete'),
        'Payroll activation paused or setup evidence missing',
      );
  }
  if (k === 'CloseTrial') {
    unique('reference');
    requireThat(
      v.day <= hotel.today && v.milestoneStatus !== 'Waived',
      'A rehearsal requires dated evidence',
    );
  }
  if (k === 'PayInquiry') {
    unique('reference');
    requireThat(
      desk &&
        review &&
        rows.some(
          (r) =>
            r.kind === 'Run' &&
            r.fields.period === v.period &&
            r.lines?.some((l) => l.employee === v.employee),
        ),
      'Select an approved payroll line',
    );
  }

  if (k === 'CostCentre') {
    unique('period', 'department');
    requireThat(
      employees.some((e) => e.fields.department === v.department),
      'Use a registered department',
    );
  }

  if (k === 'Request' && v.requestType === 'Payslip acknowledgement')
    requireThat(
      v.start.slice(0, 7) === v.end.slice(0, 7) &&
        rows.some(
          (r) =>
            r.kind === 'Run' &&
            r.fields.period === v.start.slice(0, 7) &&
            r.lines?.some(
              (l) =>
                l.employee ===
                employees.find((e) => e.fields.login === (target?.author ?? who))?.id,
            ) &&
            rows.some((t) => t.kind === 'Reconcile' && t.fields.run === r.id),
        ),
      'Choose the month of your reconciled payslip',
    );
  if (k === 'ParallelLedger') {
    unique('reference');
    requireThat(
      amount(v.gross) ===
        amount(v.net) + amount(v.paye) + amount(v.employeePension) + amount(v.otherDeductions) &&
        amount(v.employerCost) >= amount(v.gross),
      'Independent totals do not balance',
    );
  }
  if (k === 'RestRule') {
    unique('reference');
    requireThat(Number.isInteger(+v.minutes) && +v.minutes <= 1440, 'Use 0 to 1440 minutes');
  }
  if (k === 'JoinCheck') {
    unique('reference');
    requireThat(
      v.milestoneStatus !== 'Completed' || v.verifiedThrough >= hotel.today,
      'Renew expired evidence',
    );
  }
  if (k === 'HireLink') {
    unique('candidateCode');
    unique('employee');
    requireThat(
      rows.some(
        (x) =>
          x.kind === 'CandidateStage' &&
          x.fields.candidateCode === v.candidateCode &&
          x.fields.hiringStage === 'Hired',
      ),
      'Complete hiring first',
    );
  }
  if (k === 'LetterDesign') {
    unique('reference');
    requireThat(v.heading.length <= 42, 'Heading exceeds 42 characters');
  }
  if (k === 'ExitStep' || k === 'GoalCheck') {
    unique('reference');
    if (k === 'GoalCheck')
      requireThat(
        rows.some(
          (r) =>
            r.kind === 'StaffAppraisal' &&
            r.fields.employee === v.employee &&
            r.fields.period === v.period,
        ),
        'Approve appraisal first',
      );
  }
  if (k === 'AttendanceCheck') {
    permit(policy?.timekeeping === 'Enabled' && enabled('Roster planner'));
    unique('dutyRef');
    unique('reference');
    const duty = timeQueue(rows, hotel.now).find((d) => d.duty === v.dutyRef);
    requireThat(
      duty &&
        ['Certify', 'Check hours'].includes(duty.next) &&
        v.day <= hotel.today &&
        v.day >= duty.end.slice(0, 10),
      'Confirm one approved interval at this outlet first',
    );
  }
  if (k === 'StationKey') stationKey(v);
  if (k === 'KioskEvent') {
    const person = employees.find((x) => x.fields.login === (target?.author ?? who));
    const station = rows.find(
      (x) => x.kind === 'StationKey' && x.fields.stationKey === v.stationKey,
    );
    permit(
      person &&
        station &&
        enabled('Station') &&
        tools?.clock === 'Enabled' &&
        policy?.timekeeping === 'Enabled',
    );
    requireThat(v.reference === (target?.id ?? input.id), 'Invalid reference');
    checkProof(station.fields, v, person.id);
    const day = new Intl.DateTimeFormat('sv-SE', { timeZone: hotel.tz }).format(
      new Date(+v.captured),
    );
    const work = rows
      .filter(
        (x) =>
          ['Contract', 'Assignment'].includes(x.kind) &&
          x.fields.employee === person.id &&
          x.fields.start <= day &&
          x.fields.end >= day,
      )
      .sort(
        (a, b) =>
          b.fields.start.localeCompare(a.fields.start) ||
          Number(b.kind === 'Assignment') - Number(a.kind === 'Assignment'),
      )[0];
    requireThat(
      work?.fields.outlet === station.fields.outlet &&
        !rows.some(
          (x) => x.kind === 'Exit' && x.fields.employee === person.id && x.fields.day < day,
        ),
      'Check assigned outlet on the capture date',
    );
    requireThat(
      !all.some(
        (x) =>
          x.kind === 'KioskEvent' &&
          x.author === (target?.author ?? who) &&
          x.id !== (target?.id ?? input.id) &&
          x.decision !== 'Declined' &&
          v.direction === x.fields.direction &&
          Math.abs(+v.captured - Number(x.fields.captured)) < 60000,
      ),
      'Repeated punch within one minute. Review saved evidence.',
    );
  }
  if (k === 'StaffAppraisal') unique('employee', 'period');
  if (k === 'WelfareAward') {
    unique('reference');
    requireThat(+v.units > 0, 'Enter positive benefit units');
  }
  if (k === 'StaffLetter' || k === 'CandidateStage' || k === 'BadgeStyle') unique('reference');
  if (k === 'BadgeStyle') requireThat(v.heading.length <= 28, 'Use a short card heading');
  if (k === 'InterviewRating') {
    unique('reference');
    const stage = rows.find(
      (x) => x.kind === 'CandidateStage' && x.fields.candidateCode === v.candidateCode,
    )?.fields;
    requireThat(
      stage &&
        ['Shortlisted', 'Interviewed'].includes(stage.hiringStage) &&
        v.day >= stage.day &&
        v.day <= hotel.today,
      'Choose an active shortlisted or interviewed applicant',
    );
  }
  if (k === 'ReturnReview') {
    unique('reference');
    const current = (kind: string) =>
      rows.find((x) => x.kind === kind && x.fields.employee === v.employee)?.fields;
    requireThat(
      (current('Exit')?.day ?? '9999-12-31') <= v.day &&
        v.day <= hotel.today &&
        v.verifiedThrough >= hotel.today,
      'Check separation and review dates',
    );
    if (v.eligibility === 'Eligible')
      requireThat(
        !!current('ExitSignoff') &&
          ['Handover', 'Property returned', 'Access review', 'Exit interview'].every(
            (step) =>
              rows.find(
                (x) =>
                  x.kind === 'ExitStep' &&
                  x.fields.employee === v.employee &&
                  x.fields.handoverStep === step,
              )?.fields.milestoneStatus === 'Completed',
          ),
        'Complete separation checks and final settlement sign-off',
      );
  }
  if (k === 'CandidateStage') {
    const previous = same.find((s) => s.candidateCode === v.candidateCode);
    const stages = ['Applied', 'Shortlisted', 'Interviewed', 'Offered', 'Hired'];
    requireThat(
      v.day <= hotel.today &&
        (previous
          ? previous.day <= v.day &&
            stages.slice(0, 4).includes(previous.hiringStage) &&
            [stages[stages.indexOf(previous.hiringStage) + 1], 'Withdrawn', 'Rejected'].includes(
              v.hiringStage,
            )
          : v.hiringStage === 'Applied'),
      'Check hiring stage and date',
    );
  }
  if (['ContactRecord', 'LifeEvent', 'Revalidation'].includes(k)) unique('employee', 'reference');
  if (k === 'ClockRule')
    requireThat(
      Number.isInteger(+v.minutes) &&
        +v.minutes <= 180 &&
        (v.activation !== 'Live' || (enabled('Station') && tools?.clock === 'Enabled')),
      'Enable stations and check tolerance (0–180 minutes)',
    );
  if (k === 'PublishDuty')
    requireThat(
      v.start <= v.end &&
        coverage(rows, v.start, v.end, v.outlet).every((x) => x.shortfall === '0'),
      'Resolve daily staffing shortfalls before publication',
    );
  if (k === 'PublishDuty' || k === 'Availability') unique('reference');
  if (k === 'Cycle') {
    requireThat(
      v.start <= v.deadline && v.deadline <= v.day && v.end <= v.day && v.day.startsWith(v.period),
      'Check payroll dates and pay month',
    );
    requireThat(
      !same.some((s) => s.code === v.code && s.start <= v.end && s.end >= v.start),
      'Overlapping group period',
    );
  }
  if (k === 'Recurring' || k === 'WorkRate' || k === 'StopRecurring') {
    unique('reference');
    const month = v.period || v.start.slice(0, 7);
    requireThat(
      !reconciled.some((r) => r.fields.period >= month),
      'Use a month after the latest reconciliation',
    );
    if (k === 'Recurring') {
      requireThat(
        [
          'Transport allowance',
          'Meal allowance',
          'Accommodation allowance',
          'Feeding allowance',
          'Welfare',
          'Dues',
          'Acting',
        ].includes(v.category) &&
          amount(v.value) > 0 &&
          v.start.endsWith('-01') &&
          dayOffset(v.end, 1).endsWith('-01'),
        'Use eligible recurring components and whole months',
      );
      requireThat(
        !same.some(
          (s) =>
            s.employee === v.employee &&
            s.category === v.category &&
            s.start <= v.end &&
            s.end >= v.start &&
            !rows.some(
              (t) =>
                t.kind === 'StopRecurring' &&
                t.fields.originalRef === s.reference &&
                t.fields.period <= month,
            ),
        ),
        'Overlapping pay components',
      );
    }
    if (k === 'WorkRate')
      requireThat(
        +v.units > 0 && +v.units <= (v.basis === 'Hourly' ? 744 : 31) && amount(v.hourlyRate) > 0,
        'Check units and rate',
      );
    if (k === 'StopRecurring') {
      unique('originalRef');
      requireThat(
        rows.some(
          (r) =>
            r.kind === 'Recurring' &&
            r.fields.employee === v.employee &&
            r.fields.reference === v.originalRef &&
            r.fields.start.slice(0, 7) <= month &&
            r.fields.end.slice(0, 7) >= month,
        ),
        'Select an active instruction',
      );
    }
  }
  if (k === 'FilingStage') {
    const flow: Record<string, string[]> = {
      Start: ['Prepared'],
      Prepared: ['Reviewed'],
      Reviewed: ['Approved'],
      Approved: ['Submitted'],
      Submitted: ['Rejected', 'Acknowledged'],
      Rejected: ['Prepared'],
      Acknowledged: ['Verified'],
      Verified: ['Closed'],
      Closed: [],
    };
    const last = same.find((s) => s.calendar === v.calendar)?.filingStep ?? 'Start';
    const receipt = rows.find(
      (x) => x.kind === 'PortalReceipt' && x.fields.calendar === v.calendar,
    )?.fields;
    unique('reference');
    requireThat(
      rows.some((x) => x.kind === 'Calendar' && x.id === v.calendar) &&
        v.day <= hotel.today &&
        flow[last].includes(v.filingStep) &&
        !same.some((s) => s.calendar === v.calendar && s.day > v.day),
      'Check calendar and filing sequence',
    );
    if (v.filingStep === 'Acknowledged')
      requireThat(
        receipt && receipt.response === 'Accepted',
        'Attach accepted portal evidence first',
      );
    if (['Verified', 'Closed'].includes(v.filingStep))
      requireThat(
        rows.some((x) => x.kind === 'Filing' && x.fields.calendar === v.calendar),
        'Verify independent evidence first',
      );
  }

  if (k === 'TransferWindow') {
    unique('reference');
    if (deciding)
      await tx.$executeRaw`insert into payroll_window(property_id,gateway,paused,earliest) select ${p},${v.gateway},${v.activation === 'Paused'},${v.arrival}::timestamp at time zone "timeZone" from properties where id=${p} on conflict(property_id,gateway) do update set paused=excluded.paused,earliest=excluded.earliest`;
  }
  if (v.login || v.supervisor)
    for (const id of [v.login, v.supervisor].filter(Boolean))
      permit(staff.some((x) => x.id === id));
  if (k === 'StaffInvite' || k === 'Starter')
    rollout344.onboarding(all, k, v, target?.author ?? who, hotel.today, target?.id);
  if (k === 'SecurityCase') {
    requireThat(
      v.deadline >= v.day && v.outcomeNote.trim() && v.owner.trim(),
      'Record a valid response and deadline',
    );
    const previous = rows.find(
      (x) => x.kind === 'SecurityCase' && x.fields.reference === v.reference,
    );
    requireThat(!previous || previous.fields.day <= v.day, 'Check the incident timeline');
  }
  if (k === 'Grant') {
    const a = staff.find((x) => x.assignment === v.assignment && !x.outlet);
    permit(a && a.id !== who && a.id !== (target?.author ?? who));
    if (v.action === 'Grant') {
      requireThat(!v.accessUntil || v.accessUntil >= hotel.today, 'Choose a current expiry');
      requireThat(
        !ops.specialist(
          rows,
          staff.filter((m) => m.id === a.id).map((m) => m.assignment),
          v.duty === 'review' ? 'treasury' : 'review',
          hotel.today,
        ),
        'Revoke the incompatible specialist duty first',
      );
    }
    if (v.action === 'Grant') permit(!staff.some((x) => x.id === a.id && x.duty === 'Payroll'));
  }
  if (k === 'StaffExclusion') {
    unique('reference');
    requireThat(
      v.login &&
        v.verifiedThrough >= hotel.today &&
        v.outcomeNote.trim().length >= 8 &&
        staff.some((x) => x.id === v.login) &&
        !all.some(
          (r) => r.kind === 'Employee' && r.decision !== 'Declined' && r.fields.login === v.login,
        ),
      'Use an unlinked active account, reason and current approval',
    );
    requireThat(
      !same.some((f) => f.login === v.login && f.verifiedThrough >= hotel.today),
      'A current exclusion already exists',
    );
  }
  if (k === 'DirectoryNumber') {
    requireThat(
      !all.some(
        (r) =>
          r.kind === k && !r.decision && r.id !== target?.id && r.fields.employee === v.employee,
      ),
      'Directory number approval already pending',
    );
    unique('employee');
    await publishNumber(tx, p, v, rows, who, deciding);
  }
  if (k === 'Employee') {
    requireThat(
      !all.some(
        (x) =>
          x.kind === 'Employee' &&
          x.id !== target?.id &&
          !x.decision &&
          (x.fields.number === v.number || (!!v.login && x.fields.login === v.login)),
      ),
      'Staff number or login already pending approval',
    );
    await checkNumber(tx, p, v);
    unique('number');
    if (v.login) unique('login');
  }
  if (k === 'TaxTable') {
    requireThat(
      admin &&
        v.start.endsWith('-01-01') &&
        v.start.slice(0, 4) >= hotel.today.slice(0, 4) &&
        !all.some(
          (r) =>
            r.kind === 'Run' && r.decision !== 'Declined' && r.fields.period >= v.start.slice(0, 7),
        ),
      'Select 1 January of the current or a future year before drafting payroll',
    );
    parseTable(v.instructions);
    unique('start');
  }
  if (k === 'StepPolicy')
    requireThat(
      !all.some(
        (r) =>
          r.kind === 'Run' &&
          r.decision !== 'Declined' &&
          r.fields.period >= v.start.slice(0, 7) &&
          r.fields.period <= v.end.slice(0, 7),
      ) &&
        v.end >= v.start &&
        amount(v.percent) <= 10000 &&
        rows.some((x) => x.kind === 'Grade' && x.fields.code === v.grade) &&
        !same.some((x) => x.grade === v.grade && x.start <= v.end && x.end >= v.start),
      'Use an unprocessed non-overlapping grade period and 0 to 100 percent',
    );
  if (k === 'SharePage')
    requireThat(
      tools?.documents === 'Enabled' &&
        v.verifiedThrough >= hotel.today &&
        rows.some(
          (x) => x.kind === 'Document' && x.id === v.scanId && x.fields.employee === v.employee,
        ) &&
        !rows.some((x) => x.kind === 'Dispose' && x.fields.scanId === v.scanId),
      'Check owner, document and expiry',
    );
  if (k === 'HotelKPI') {
    unique('employee', 'outlet', 'period', 'metric');
    requireThat(/^\d{1,8}$/.test(v.goalUnits) && +v.goalUnits > 0, 'Check target units');
  }
  if (k === 'TeamAward') unique('reference');
  if (k === 'HotelOutput') {
    requireThat(
      /^\d{1,8}$/.test(v.goalUnits) && +v.goalUnits > 0 && amount(v.percent) <= 10000,
      'Check target and commission percentage',
    );
    unique('employee', 'period', 'outlet', 'measure');
  }
  if (k === 'ServiceLog') {
    unique('reference');
    requireThat(+v.units > 0, 'Enter a positive quantity');
    if (v.serviceAction === 'Laundry returned')
      requireThat(
        same
          .filter((x) => x.employee === v.employee && x.day <= v.day)
          .reduce(
            (s, x) =>
              s +
              (x.serviceAction === 'Laundry sent'
                ? +x.units
                : x.serviceAction === 'Laundry returned'
                  ? -Number(x.units)
                  : 0),
            0,
          ) >= +v.units,
        'Return only items held',
      );
  }
  if (k === 'LossCase') {
    const prev = same.find((x) => x.caseRef === v.caseRef);
    requireThat(
      v.deadline >= v.day &&
        v.day <= hotel.today &&
        (prev
          ? ['Open', 'Investigating'].includes(prev.investigation) &&
            v.investigation !== 'Open' &&
            ['employee', 'lossType', 'outlet', 'value', 'day'].every((key) => prev[key] === v[key])
          : v.investigation === 'Open'),
      'Check case history, outcome and dates',
    );
  }
  if (k === 'Grade') unique('code', 'start');
  if (k === 'Policy')
    requireThat(
      same.every((x) => x.employer === v.employer),
      'Use one legal employer per property',
    );
  if (k === 'Assignment') {
    requireThat(
      rows.some(
        (x) => x.kind === 'Grade' && x.fields.code === v.grade && x.fields.start <= v.start,
      ),
      'Grade must be approved',
    );
    requireThat(
      rows.some(
        (x) =>
          x.kind === 'Contract' &&
          x.fields.employee === v.employee &&
          x.fields.start <= v.start &&
          x.fields.end >= v.end,
      ),
      'Check contract dates',
    );
    unique('employee', 'start');
  }
  if (k === 'Contract') {
    requireThat(
      rows.some(
        (x) => x.kind === 'Grade' && x.fields.code === v.grade && x.fields.start <= v.start,
      ),
      'Approve the grade first',
    );
    requireThat(
      !same.some((x) => x.employee === v.employee && x.start <= v.end && x.end >= v.start),
      'Overlapping employment terms',
    );
  }
  if (k === 'Supplement') {
    requireThat(
      policy?.preview === 'Enabled' && tools?.offCycle === 'Enabled' && hotel.currency === 'NGN',
      'Enable off-cycle reviews and payroll previews',
    );
    verifyProviderTotals(v);
    verifyOpening(k, v, rows, hotel.today);
    requireThat(
      rows.some(
        (x) =>
          x.kind === 'Contract' &&
          x.fields.employee === v.employee &&
          x.fields.start.slice(0, 7) <= v.period,
      ),
      'Missing employment terms',
    );
    if (v.purpose === 'Final pay')
      requireThat(
        rows.some(
          (x) =>
            x.kind === 'Exit' &&
            x.fields.employee === v.employee &&
            x.fields.day.slice(0, 7) <= v.period,
        ),
        'Confirm separation before final pay',
      );
  }
  if (['Supplement', 'Correction', 'Adjustment'].includes(k)) {
    requireThat(
      !rows.some(
        (r) =>
          ['Supplement', 'Correction', 'Adjustment'].includes(r.kind) &&
          r.fields.reference === v.reference,
      ),
      'Payroll source already applied',
    );
  }
  if (k === 'Exit') unique('employee');
  if (k === 'Clearance') {
    unique('employee');
    requireThat(
      rows.some(
        (x) => x.kind === 'Exit' && x.fields.employee === v.employee && x.fields.day <= v.day,
      ) && v.day <= hotel.today,
      'Verify the separation first',
    );
  }
  if (k === 'Correction') {
    unique('reference');
    const run = rows.find((x) => x.kind === 'Run' && x.id === v.run);
    requireThat(
      run?.lines?.some((l) => l.employee === v.employee) &&
        run.fields.period < v.period &&
        rows.some((x) => x.kind === 'Reconcile' && x.fields.run === run.id) &&
        amount(v.value) > 0,
      'Select a previously reconciled employee and a later period',
    );
    requireThat(
      rows.some(
        (x) =>
          x.kind === 'Contract' &&
          x.fields.employee === v.employee &&
          x.fields.start.slice(0, 7) <= v.period &&
          x.fields.end.slice(0, 7) >= v.period,
      ) &&
        !rows.some(
          (x) =>
            x.kind === 'Exit' &&
            x.fields.employee === v.employee &&
            x.fields.day.slice(0, 7) < v.period,
        ),
      'Correction requires an active payroll period',
    );
  }
  if (k === 'Document') unique('employee', 'reference');
  if (k === 'Bank') requireThat(v.verifiedThrough >= hotel.today, 'Expired verification');
  if (k === 'Payment')
    requireThat(
      amount(v.value) > 0 &&
        (rows.find((x) => x.kind === 'Bank' && x.fields.employee === v.employee)?.fields
          .verifiedThrough ?? '') >= hotel.today,
      'Verify payee details first',
    );
  if (k === 'Time' || k === 'Leave' || k === 'Contract')
    requireThat(
      !rows.some(
        (x) =>
          x.kind === 'Exit' &&
          x.fields.employee === v.employee &&
          x.fields.day < (v.end || v.departure.slice(0, 10)),
      ),
      'Check separation date',
    );
  if (k === 'Policy') {
    for (const [flag, rate] of [
      ['NHF', 'housingRate'],
      ['NSITF', 'compensationRate'],
      ['ITF', 'trainingRate'],
    ]) {
      requireThat(
        v[flag] !== 'Enabled' || +v[rate] > 0,
        'Use an evidenced exemption instead of zero rate',
      );
    }
  }
  if (k === 'Time' || k === 'Leave') {
    permit(fromSelf || fromClock || teamScope(v));
    const a = v.arrival || v.start + 'T00:00',
      b = v.departure || dayOffset(v.end, 1) + 'T00:00';
    requireThat(
      rows.some(
        (x) =>
          x.kind === 'Contract' &&
          x.fields.employee === v.employee &&
          a >= x.fields.start &&
          b <= dayOffset(x.fields.end, 1) + 'T00:00',
      ),
      'Employment terms must cover the interval',
    );
    if (k === 'Leave') {
      const [active] = await tx.$queryRaw<
        { sealed: string }[]
      >`select sealed from workforce_clock where property_id=${p} and employee=${v.employee}`;
      if (active)
        requireThat(
          JSON.parse(crypto.decrypt(active.sealed)).arrival >= b || hotel.now < a,
          'Resolve the active shift before recording leave',
        );
    }
    if (k === 'Time') {
      interval(v);
      requireThat(b <= hotel.now && Number.isInteger(+v.breakMinutes), 'Check departure or break');
    }
    requireThat(
      !rows.some(
        (x) =>
          ['Time', 'Leave'].includes(x.kind) &&
          x.fields.employee === v.employee &&
          (x.fields.arrival || x.fields.start + 'T00:00') < b &&
          (x.fields.departure || dayOffset(x.fields.end, 1) + 'T00:00') > a,
      ),
      'Work or leave already recorded in this interval',
    );
  }
  if (['Leave', 'Balance', 'Accrual', 'CancelLeave'].includes(k)) {
    validateLeaveChange(
      k,
      v,
      rows,
      reconciled.map((r) => r.fields.period),
      hotel.today,
    );
    if (k === 'Accrual' || k === 'CancelLeave') unique('reference');
  }
  if (k === 'Adjustment' || k === 'Balance' || k === 'Pool') unique('reference');
  if (k === 'Pool') {
    requireThat(+v.points > 0 && +v.amount > 0, 'Set a positive amount and points');
    unique('period', 'pool');
  }
  if (k === 'Points') {
    unique('employee', 'poolId');
    const pool = rows.find((x) => x.kind === 'Pool' && x.id === v.poolId);
    requireThat(
      pool &&
        +v.points > 0 &&
        pool.fields.period === v.period &&
        same
          .filter((x) => x.poolId === v.poolId)
          .reduce((s, x) => s + amount(x.points), amount(v.points)) <= amount(pool.fields.points),
      'Check period and remaining service points',
    );
  }
  if (k === 'Overtime') {
    unique('work');
    const shift = rows.find(
      (x) => x.kind === 'Time' && x.id === v.work && x.fields.employee === v.employee,
    );
    requireThat(
      shift &&
        shift.fields.arrival.startsWith(v.period) &&
        Number.isInteger(+v.minutes) &&
        +v.minutes > 0 &&
        +v.minutes <= interval(shift.fields).minutes &&
        +v.hourlyRate > 0,
      'Check approved shift, period, minutes and hourly rate',
    );
  }
  if (k === 'CostBase') {
    unique('period');
    requireThat(+v.value > 0 && +v.units > 0, 'Enter revenue and output');
  }
  if (k === 'Schedule') {
    unique('loanRef');
    const loan = rows.find(
      (x) =>
        x.kind === 'Loan' && x.fields.reference === v.loanRef && x.fields.employee === v.employee,
    )?.fields;
    requireThat(
      loan &&
        loan.day.slice(0, 7) <= v.period &&
        Number.isInteger(+v.units) &&
        +v.units > 0 &&
        +v.units <= 120 &&
        amount(loan.value) >= +v.units &&
        !rows.some(
          (x) =>
            x.kind === 'Adjustment' &&
            x.fields.employee === v.employee &&
            x.fields.category === loan.category,
        ),
      'Check loan, repayment months and prior manual recoveries',
    );
    requireThat(
      !reconciled.some((x) => x.fields.period >= v.period),
      'Start after the last reconciled month',
    );
  }
  if (
    k === 'Adjustment' &&
    ['Notice pay', 'Leave payout', 'Severance', 'Gratuity'].includes(v.category)
  ) {
    unique('employee', 'period', 'category');
    requireThat(
      rows.some(
        (x) =>
          x.kind === 'Exit' &&
          x.fields.employee === v.employee &&
          x.fields.day.slice(0, 7) === v.period,
      ),
      'Approve exit in this payroll period first',
    );
  }
  if (k === 'Loan') unique('reference');
  if (k === 'Adjustment' && ['Loan', 'Advance'].includes(v.category)) {
    requireThat(
      !rows.some(
        (x) =>
          x.kind === 'Schedule' &&
          x.fields.employee === v.employee &&
          rows.some(
            (l) =>
              l.kind === 'Loan' &&
              l.fields.reference === x.fields.loanRef &&
              l.fields.category === v.category,
          ),
      ),
      'Already on scheduled recovery',
    );
    const principal = rows
      .filter(
        (x) =>
          x.kind === 'Loan' &&
          x.fields.employee === v.employee &&
          x.fields.category === v.category &&
          x.fields.day.slice(0, 7) <= v.period,
      )
      .reduce((sum, x) => sum + amount(x.fields.value), 0);
    requireThat(
      same
        .filter((x) => x.employee === v.employee && x.category === v.category)
        .reduce((sum, x) => sum + amount(x.value), amount(v.value)) <= principal,
      'Recovery exceeds approved balance',
    );
  }
  if (k === 'Leave') {
    const available = leaveBalance(rows, v.employee, v.leaveType);
    requireThat(
      +v.units > 0 &&
        +v.units <= 1 + (Date.parse(v.end) - Date.parse(v.start)) / 86400000 &&
        (v.leaveType === 'Unpaid' || amount(v.units) <= available),
      'Check working days and available leave credits',
    );
  }
  if (k === 'Contract')
    requireThat(
      !employees.some(
        (x) => x.id === v.employee && ['Agency', 'Contractor'].includes(x.fields.employment),
      ),
      'Keep agency and contractor invoices outside direct payroll',
    );
  if (
    ['Cumulative', 'Correction', 'Adjustment', 'Points', 'Pool', 'Overtime', 'External'].includes(k)
  )
    requireThat(
      !rows.some(
        (x) =>
          x.kind === 'Reconcile' &&
          rows.some((t) => t.id === x.fields.run && t.fields.period === v.period),
      ),
      'Use a later adjustment for a reconciled period',
    );
  if (k === 'Declaration') unique('employee', 'year', 'reference');
  if (k === 'Cumulative' || (k === 'External' && v.scheme === 'PAYE')) {
    requireThat(
      !rows.some(
        (x) =>
          x.fields.employee === v.employee &&
          x.fields.period === v.period &&
          (x.kind === 'Cumulative' || (x.kind === 'External' && x.fields.scheme === 'PAYE')),
      ),
      'PAYE input already recorded for this month',
    );
    if (k === 'Cumulative') {
      unique('reference');
      requireThat(amount(v.liability) >= amount(v.withheld), 'Resolve credits with your provider');
    }
  }
  if (k === 'External') unique('employee', 'scheme', 'period');
  if (k === 'Salary' || k === 'Exception')
    requireThat(
      !same.some(
        (x) =>
          x.employee === v.employee &&
          x.scheme === v.scheme &&
          x.start <= v.end &&
          x.end >= v.start,
      ),
      'Overlapping exception',
    );
  if (k === 'FilingImage')
    requireThat(
      tools?.documents === 'Enabled' &&
        (deciding || input.scan) &&
        v.day <= hotel.today &&
        rows.some((x) => x.kind === 'Calendar' && x.id === v.calendar),
      'Check date, obligation and receipt page',
    );
  if (k === 'Filing') {
    unique('calendar');
    const response = rows.find(
      (x) => x.kind === 'PortalReceipt' && x.fields.calendar === v.calendar,
    );
    requireThat(
      v.day <= hotel.today &&
        (!response || (response.fields.response === 'Accepted' && response.fields.day <= v.day)) &&
        !all.some(
          (x) => x.kind === 'PortalReceipt' && !x.decision && x.fields.calendar === v.calendar,
        ),
      'Confirm acceptance and filing date first',
    );
    requireThat(
      rows.some((x) => x.id === v.calendar && x.kind === 'Calendar'),
      'Unknown obligation',
    );
  }
  let lines: Snapshot[] | undefined;
  if (k === 'StaffLetter') {
    const style = rows.find((x) => x.kind === 'LetterDesign');
    if (style)
      lines = [
        {
          employee: v.employee,
          number: employees.find((x) => x.id === v.employee)!.fields.number,
          details: { heading: style.fields.heading, accent: style.fields.accent },
        },
      ];
    if (deciding)
      requireThat(
        JSON.stringify(lines) === JSON.stringify(target!.lines),
        'Stationery changed. Prepare a new letter',
      );
  }
  if (k === 'LabourPlan') {
    unique('reference');
    requireThat(
      Number.isInteger(+v.units) && hotel.currency === 'NGN',
      'Enter whole occupied room nights in NGN hotel',
    );
  }
  if (k === 'TeamPool') {
    permit(policy?.preview === 'Enabled' && hotel.currency === 'NGN');
    unique('period', 'outlet', 'incentive');
    unique('reference');
    requireThat(
      v.period < hotel.today.slice(0, 7) && !reconciled.some((x) => x.fields.period === v.period),
      'Choose an open completed month and positive amount',
    );
    const source = amount(v.amount) === 0 ? await outletPool(tx, p, v) : undefined;
    lines = allocate(rows, v, source?.value ?? amount(v.amount));
    if (source)
      for (const l of lines)
        Object.assign(l.details, {
          posPool: money(source.value),
          bills: source.bills,
          splitBills: source.splits,
        });
    requireThat(lines.length, 'No approved shifts');
    requireThat(
      earnings([{ kind: k, id: 'draft', fields: v, lines }]).every((x) => x.unallocated === '0.00'),
      'Incentive shares must match the source',
    );
    if (deciding)
      requireThat(
        JSON.stringify(lines) === JSON.stringify(target!.lines),
        'Attendance or POS totals changed. Recalculate',
      );
  }
  if (k === 'SalesBonus') {
    permit(
      enabled('Hospitality') &&
        policy?.preview === 'Enabled' &&
        policy?.benefits === 'Enabled' &&
        hotel.currency === 'NGN',
    );
    unique('employee', 'period');
    unique('reference');
    const person = employees.find((x) => x.id === v.employee);
    requireThat(
      person &&
        person.fields.login &&
        v.period < hotel.today.slice(0, 7) &&
        !reconciled.some((x) => x.fields.period === v.period),
      'Choose linked employee and completed open month',
    );
    const result = await commission(tx, p, person.fields.login, v);
    lines = [{ employee: person.id, number: person.fields.number, details: result }];
    if (deciding)
      requireThat(
        JSON.stringify(lines) === JSON.stringify(target!.lines),
        'Sales changed. Recalculate',
      );
  }

  if (k === 'CycleReceipt' || k === 'ExitEstimate') {
    permit(policy?.preview === 'Enabled' && hotel.currency === 'NGN');
    unique('reference');
    if (k === 'CycleReceipt') {
      unique('cycleReference');
      const periodPay = rows.find(
        (x) =>
          x.kind === 'CyclePay' &&
          x.fields.reference === v.cycleReference &&
          x.fields.employee === v.employee,
      )?.lines?.[0]?.details;
      requireThat(
        periodPay &&
          periodPay.period === v.period &&
          v.day <= hotel.today &&
          v.day >= periodPay.end &&
          amount(v.value) > 0 &&
          amount(periodPay.net) === amount(v.value) &&
          !reconciled.some((x) => x.fields.period === v.period),
        'Check cycle, month, payment date, paid net and reconciliation lock',
      );
    } else {
      unique('employee', 'period');
      requireThat(
        rows.some(
          (x) =>
            x.kind === 'Exit' &&
            x.fields.employee === v.employee &&
            x.fields.day.startsWith(v.period),
        ),
        'Select the approved exit month',
      );
      const leave = Number((BigInt(amount(v.hourlyRate)) * BigInt(amount(v.units)) + 50n) / 100n);
      const due = leave + amount(v.amount) - amount(v.otherDeductions);
      requireThat(Number.isSafeInteger(due) && due >= 0, 'Check final earnings and deductions');
      lines = [
        {
          employee: v.employee,
          number: employees.find((x) => x.id === v.employee)!.fields.number,
          details: { leaveValue: (leave / 100).toFixed(2), net: (due / 100).toFixed(2) },
        },
      ];
    }
  }
  if (k === 'ExitSignoff') {
    unique('employee');
    unique('reference');
    const estimate = rows.find(
      (r) =>
        r.kind === 'ExitEstimate' &&
        r.fields.employee === v.employee &&
        r.fields.period === v.period,
    );
    const run = reconciled.find((r) => r.fields.period === v.period);
    const final = run?.lines?.find((l) => l.employee === v.employee);
    const clearance = rows.find((r) => r.kind === 'Clearance' && r.fields.employee === v.employee);
    requireThat(
      estimate?.lines?.[0] &&
        run &&
        final &&
        clearance &&
        v.day >= clearance.fields.day &&
        v.day <= hotel.today,
      'Complete HR clearance and reconcile the exit month first',
    );
    const net = amount(final.details.net);
    const cleared = position(run, rows).payees.find((l) => l.number === final.number);
    requireThat(
      net === amount(estimate.lines[0].details.net) &&
        (!net ||
          (cleared?.status === 'Cleared' &&
            rows.some(
              (r) => r.kind === 'Statement' && r.fields.run === run.id && r.fields.day <= v.day,
            ))),
      'Resolve final net variance and match the cleared bank statement',
    );
    lines = [
      {
        employee: v.employee,
        number: final.number,
        details: {
          ...estimate.lines[0].details,
          payroll: run.fields.reference,
          bank: cleared?.reference || 'No balance',
          assets: clearance.fields.returned,
          access: clearance.fields.accessClosed,
        },
      },
    ];
  }
  if (k === 'CyclePay') {
    permit(policy?.preview === 'Enabled' && hotel.currency === 'NGN');
    unique('reference');
    lines = [calculateCycle(rows, v)];
    requireThat(
      !reconciled.some((r) => r.fields.period === lines![0].details.period) &&
        lines[0].details.end <= hotel.today,
      'Select a completed cycle in an open pay month',
    );
    if (deciding)
      requireThat(
        JSON.stringify(lines) === JSON.stringify(target!.lines),
        'Inputs changed. Recalculate period pay',
      );
  }
  if (k === 'Run') {
    requireThat(
      policy?.preview === 'Enabled' && policy['Group life'] !== 'Unresolved',
      'Enable previews and resolve group life first',
    );
    requireThat(hotel.currency === 'NGN', 'This preview supports NGN only');
    unique('period', 'reference');
    requireThat(
      !rows.some(
        (x) =>
          x.kind === 'Reconcile' &&
          rows.some((r) => r.id === x.fields.run && r.fields.period === v.period),
      ),
      'Period already reconciled',
    );
    requireThat(
      !all.some(
        (r) =>
          ((r.kind === 'StaffPurchase' && r.fields.period === v.period) ||
            (r.kind === 'ReleasePurchase' &&
              rows.some((c) => c.id === r.fields.referenceId && c.fields.period === v.period))) &&
          !r.decision,
      ),
      'Review pending staff purchases before closing payroll',
    );
    lines = preview(rows, v.period);
    for (const l of lines)
      verifyOpening(k, { employee: l.employee, period: v.period }, rows, hotel.today);
    await recoverPurchases(tx, p, rows, v.period, lines, false, who, target?.id ?? input.id);
    requireThat(
      payBridge({ kind: k, id: 'draft', fields: v, lines }, []).every(
        (x) => x.check === 'Balanced',
      ),
      'Payroll components do not balance',
    );
    if (deciding)
      requireThat(
        JSON.stringify(lines) === JSON.stringify(target!.lines),
        'Inputs changed. Decline and prepare again.',
      );
  }
  if (k === 'Reconcile' || k === 'Payment') {
    const run = rows.find((x) => x.kind === 'Run' && x.id === v.run);
    requireThat(run?.lines, 'Missing approved run');
    if (k === 'Reconcile') {
      permit(run.author !== who);
      requireThat(
        !same.some((x) =>
          rows.some((t) => t.id === x.run && t.fields.period === run.fields.period),
        ),
        'Period already reconciled',
      );
      requireThat(
        JSON.stringify(run.lines) === JSON.stringify(preview(rows, run.fields.period)),
        'Recalculate after changes',
      );
      reconcile(run.lines, v.providerLines);
      await recoverPurchases(
        tx,
        p,
        rows,
        run.fields.period,
        run.lines,
        deciding && livePayrollEnabled(),
        who,
        run.id,
      );
    } else {
      unique('reference');
      requireThat(
        rows.some((x) => x.kind === 'Reconcile' && x.fields.run === run.id) &&
          amount(v.value) ===
            amount(run.lines.find((x) => x.employee === v.employee)?.details.net ?? ''),
        'Verify reconciled net amount',
      );
      requireThat(
        !rows.some(
          (x) =>
            x.kind === 'Payment' &&
            x.fields.run === v.run &&
            x.fields.employee === v.employee &&
            outcome(x, rows) !== 'Rejected',
        ),
        'Already settled or unknown response outstanding',
      );
    }
  }
  if (deciding) {
    await tx.$executeRaw`update workforce_records set decision='Approved',reason=${crypto.encrypt(input.reason)},reviewer=${who},decided=clock_timestamp() where property_id=${p} and id=${target!.id}`;
  } else {
    const sealed = crypto.encrypt(JSON.stringify({ fields: v, reason: input.reason, lines }));
    await tx.$executeRaw`insert into workforce_records(property_id,id,author,kind,sealed) values(${p},${input.id},${who},${k},${sealed})`;
    if (k === 'FilingImage' || k === 'Document' || k === 'Guide') {
      const page = crypto.encrypt(await cleanScan(input.scan!));
      await tx.$executeRaw`insert into workforce_scans(property_id,record_id,sealed) values(${p},${input.id},${page})`;
    }
  }
  await audit(input.kind + ' ' + (deciding ? target!.id : input.id));
  return { ok: true };
}
