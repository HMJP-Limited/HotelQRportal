import { useMyShifts } from '../../desktop/my-shifts.js';
import './shift-range.css';

export type OrderShiftRange = {
  outletId: string;
  outletName: string;
  shiftId?: string;
  kind: 'current' | 'previous' | 'today';
  start: string | number;
  end: string | number;
};

export function ShiftRanges({ ranges, zone }: { ranges: OrderShiftRange[]; zone: string }) {
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  return (
    <details className="order-shift-ranges">
      <summary>
        {ranges.length === 1
          ? ranges[0]!.kind === 'today'
            ? 'No scheduled shift · today'
            : (ranges[0]!.kind === 'previous' ? 'Previous shift · ' : '') +
              time.formatRange(new Date(ranges[0]!.start), new Date(ranges[0]!.end))
          : 'Shift ranges by outlet'}
      </summary>
      <ul>
        {ranges.map((range) => (
          <li key={range.outletId}>
            <strong>{range.outletName}</strong>
            {' · '}
            {range.kind === 'today' ? (
              'Today (no scheduled shift)'
            ) : (
              <>
                {range.kind === 'previous' && 'Previous shift · '}
                {time.formatRange(new Date(range.start), new Date(range.end))}
              </>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function TillShiftRanges({
  propertyId,
  operator,
  outlets,
}: {
  propertyId: string;
  operator: string;
  outlets: string[];
}) {
  const { data } = useMyShifts(propertyId, operator);
  if (!data) return null;
  const ranges = data.outlets
    .filter((site) => outlets.includes(site.id))
    .map((site) => {
      const shift = site.current ?? site.previous;
      return {
        outletId: site.id,
        outletName: site.name,
        kind: site.current
          ? ('current' as const)
          : shift
            ? ('previous' as const)
            : ('today' as const),
        start: shift?.start ?? 0,
        end: shift?.end ?? 0,
      };
    });
  return ranges.length ? <ShiftRanges ranges={ranges} zone={data.zone} /> : null;
}
