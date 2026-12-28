import './report-period.css';

export const titles = {
  shift: 'My shift',
  last_shift: 'My Last Shift',
  today: 'Today',
  day: 'Daily',
  week: 'Weekly',
  month: 'Monthly',
  quarter: 'Quarterly',
  year: 'Yearly',
  range: 'Date range',
  all: 'All dates',
};
type Kind = keyof typeof titles;
export type Selection = {
  kind: Kind;
  anchor?: string;
  through?: string;
  fromTime?: string;
  untilTime?: string;
};
export function rangeTimes(v: Selection) {
  return v.kind === 'range'
    ? {
        ...(v.fromTime ? { fromTime: v.fromTime } : {}),
        ...(v.untilTime ? { untilTime: v.untilTime } : {}),
      }
    : {};
}

// Do date-only arithmetic in UTC. The API supplies the hotel date and maps the
// inclusive bounds to local midnights, including across clock changes.
export function bounds(value: Selection, today: string, limit = 370) {
  const anchor = value.anchor ?? today;
  const date = new Date(anchor + 'T00:00:00Z');
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  let start = anchor,
    end = anchor;
  if (value.kind === 'range') end = value.through ?? anchor;
  if (
    anchor &&
    Number.isFinite(+date) &&
    ['week', 'month', 'quarter', 'year'].includes(value.kind)
  ) {
    if (value.kind === 'week') date.setUTCDate(date.getUTCDate() - date.getUTCDay());
    else if (value.kind === 'month') date.setUTCDate(1);
    else if (value.kind === 'quarter') date.setUTCMonth(Math.floor(date.getUTCMonth() / 3) * 3, 1);
    else date.setUTCMonth(0, 1);
    start = iso(date);
    if (value.kind === 'week') date.setUTCDate(date.getUTCDate() + 6);
    else if (value.kind === 'month') date.setUTCMonth(date.getUTCMonth() + 1, 0);
    else if (value.kind === 'quarter') date.setUTCMonth(date.getUTCMonth() + 3, 0);
    else date.setUTCMonth(11, 31);
    end = iso(date);
    if (end > today) end = today;
  }
  const error =
    !start || !end || !Number.isFinite(+date)
      ? 'Choose valid dates.'
      : anchor > today || end > today
        ? 'Choose today or an earlier date.'
        : start > end
          ? 'End date must be on or after the start date.'
          : value.kind === 'range' &&
              start === end &&
              value.untilTime &&
              (value.fromTime || '00:00') >= value.untilTime
            ? 'End time must follow start time. Choose the next date for overnight reports.'
            : Date.parse(end) - Date.parse(start) >= limit * 86400000
              ? 'Choose up to ' + limit + ' calendar days.'
              : '';
  return { start, end, error };
}

export function PeriodPicker({
  today,
  value,
  change,
  options,
  label,
  limit,
  times,
}: {
  today: string;
  value: Selection;
  change: (value: Selection) => void;
  options: Kind[];
  label: string;
  limit?: number;
  times?: boolean;
}) {
  const { kind } = value;
  const { start, end, error } = bounds(value, today, limit);
  const range = kind === 'range';
  return (
    <div className="report-period">
      <select
        aria-label={label + ' period'}
        value={kind}
        disabled={!today}
        onChange={(e) => {
          const next = e.target.value as Kind;
          const anchor = ['shift', 'last_shift', 'today', 'all'].includes(next)
            ? undefined
            : value.anchor;
          change({ kind: next, anchor });
        }}
      >
        {options.map((k) => (
          <option key={k} value={k}>
            {titles[k]}
          </option>
        ))}
      </select>
      {!['shift', 'last_shift', 'today', 'all'].includes(kind) && (
        <>
          <input
            type="date"
            aria-label={range ? label + ' from' : label + ' date'}
            max={today}
            value={value.anchor ?? today}
            onChange={(e) => change({ ...value, anchor: e.target.value })}
          />
          {range && (
            <>
              {times && (
                <input
                  type="time"
                  aria-label={label + ' start time'}
                  value={value.fromTime ?? ''}
                  onChange={(e) => change({ ...value, fromTime: e.target.value })}
                />
              )}
              <span>to</span>
              <input
                type="date"
                aria-label={label + ' through'}
                min={start}
                max={today}
                value={end}
                onChange={(e) => change({ ...value, through: e.target.value })}
              />
              {times && (
                <>
                  <input
                    type="time"
                    aria-label={label + ' end time'}
                    value={value.untilTime ?? ''}
                    onChange={(e) => change({ ...value, untilTime: e.target.value })}
                  />
                  <small>Hotel time · End time excluded · Leave times blank for full days</small>
                  {(value.fromTime || value.untilTime) && (
                    <button
                      type="button"
                      onClick={() =>
                        change({ ...value, fromTime: undefined, untilTime: undefined })
                      }
                    >
                      Clear times
                    </button>
                  )}
                </>
              )}
            </>
          )}
          {error ? (
            <small role="alert">{error}</small>
          ) : (
            !range &&
            kind !== 'day' && (
              <small>
                {start} – {end}
              </small>
            )
          )}
        </>
      )}
    </div>
  );
}
