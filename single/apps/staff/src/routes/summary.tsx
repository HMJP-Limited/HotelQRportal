import type { Selection } from '../desktop/report-period.js';
import { createFileRoute, redirect, useNavigate, useRouter } from '@tanstack/react-router';
import { currentUser } from '../lib/auth.js';
import { SummaryReport, canViewSummary } from '../desktop/daily-summary.js';

function readRange(value: unknown): Selection | undefined {
  if (!value || typeof value !== 'object') return;
  const { kind, anchor, through, fromTime, untilTime } = value as Record<string, unknown>;
  if (kind !== 'range' || typeof anchor !== 'string' || typeof through !== 'string') return;
  return {
    kind: 'range' as const,
    anchor,
    through,
    fromTime: typeof fromTime === 'string' ? fromTime : undefined,
    untilTime: typeof untilTime === 'string' ? untilTime : undefined,
  };
}
export const Route = createFileRoute('/summary')({
  validateSearch: (s: Record<string, unknown>) => ({
    range: readRange(s.range),
    propertyId: typeof s.propertyId === 'string' ? s.propertyId : undefined,
    lastShift: typeof s.lastShift === 'string' ? s.lastShift : undefined,
    outletId: typeof s.outletId === 'string' ? s.outletId : undefined,
  }),
  beforeLoad: () => {
    if (!currentUser()) throw redirect({ to: '/login' });
    if (!canViewSummary()) throw redirect({ to: '/' });
  },
  component: SummaryPage,
});
function SummaryPage() {
  const { outletId, propertyId, lastShift, range } = Route.useSearch();
  const router = useRouter();
  const navigate = useNavigate();
  return (
    <SummaryReport
      key={[currentUser()!.id, propertyId, outletId, lastShift, JSON.stringify(range)].join(':')}
      propertyId={propertyId}
      range={range}
      lastShift={lastShift}
      site={outletId}
      close={() =>
        router.history.canGoBack() ? router.history.back() : void navigate({ to: '/' })
      }
    />
  );
}
