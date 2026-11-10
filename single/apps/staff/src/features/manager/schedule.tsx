import { useEffect, useState } from 'react';
import { CreateStaffShiftSchema, SchedulableStaffRoleSchema } from '@hotelqr/contracts';
import {
  localInput,
  nameOf,
  type Outlet,
  type ScheduleInput,
  type StaffDirectoryEntry,
  type StaffShift,
} from './types.js';
export function ShiftForm({
  shift,
  staff,
  outlets,
  propertyZone,
  disabled,
  busy,
  submit,
  close,
}: {
  shift?: StaffShift;
  staff: StaffDirectoryEntry[];
  outlets: Outlet[];
  propertyZone?: string;
  disabled: boolean;
  busy: boolean;
  submit: (input: ScheduleInput) => Promise<unknown>;
  close: () => void;
}) {
  const [userId, setUserId] = useState(shift?.userId ?? staff[0]?.id ?? ''),
    [role, setRole] = useState(shift?.role ?? 'runner'),
    [outletId, setOutletId] = useState(shift?.outletId ?? ''),
    [starts, setStarts] = useState(shift ? localInput(shift.startsAt) : ''),
    [ends, setEnds] = useState(shift ? localInput(shift.endsAt) : ''),
    [status, setStatus] = useState<'scheduled' | 'completed'>(
      shift?.status === 'completed' ? 'completed' : 'scheduled',
    ),
    [error, setError] = useState('');
  const selected = staff.find((s) => s.id === userId),
    roles = [
      ...new Set(
        selected?.roleAssignments
          .map((r) => r.role)
          .filter((r) => SchedulableStaffRoleSchema.options.includes(r as never)) ?? [],
      ),
    ],
    assignments = selected?.roleAssignments.filter((r) => r.role === role) ?? [],
    wide = assignments.some((r) => !r.outletId),
    allowed = wide ? outlets : outlets.filter((o) => assignments.some((r) => r.outletId === o.id));
  useEffect(() => {
    if (!roles.includes(role) && roles[0]) setRole(roles[0]);
  }, [userId, role, roles.join('|')]);
  useEffect(() => {
    if (outletId && !allowed.some((o) => o.id === outletId))
      setOutletId(wide ? '' : (allowed[0]?.id ?? ''));
    else if (!outletId && !wide && allowed[0]) setOutletId(allowed[0].id);
  }, [outletId, wide, allowed.map((o) => o.id).join('|')]);
  const duration = Date.parse(ends) - Date.parse(starts),
    invalidTime = Boolean(
      starts && ends && (!Number.isFinite(duration) || duration < 900000 || duration > 86400000),
    ),
    validScope = Boolean(
      selected &&
      roles.includes(role) &&
      (outletId ? allowed.some((o) => o.id === outletId) : wide),
    ),
    deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <form
      className="manager-form manager-shift-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setError('');
        if (disabled || invalidTime || !validScope || !starts || !ends) return;
        const data = new FormData(e.currentTarget),
          payload = {
            userId,
            outletId: outletId || null,
            role,
            section: String(data.get('section') ?? '').trim() || null,
            floor: String(data.get('floor') ?? '').trim() || null,
            startsAt: new Date(starts).toISOString(),
            endsAt: new Date(ends).toISOString(),
            notes: String(data.get('notes') ?? '').trim() || null,
          };
        const parsed = CreateStaffShiftSchema.safeParse(payload);
        if (!parsed.success) {
          setError('Check the staff member, role, coverage and shift times.');
          return;
        }
        try {
          await submit({ ...parsed.data, ...(shift ? { status } : {}) });
          close();
        } catch (error) {
          setError(error instanceof Error ? error.message : 'The shift could not be saved.');
        }
      }}
    >
      <p className="manager-muted">
        Enter times in your device time zone, {deviceZone}. The schedule is displayed in{' '}
        {propertyZone ?? 'the property time zone'}. Shifts must last 15 minutes to 24 hours.
      </p>
      <label>
        Staff member
        <select autoFocus required value={userId} onChange={(e) => setUserId(e.target.value)}>
          <option value="">Choose active staff…</option>
          {staff.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} · {s.email}
            </option>
          ))}
        </select>
      </label>
      <label>
        Role
        <select required value={role} onChange={(e) => setRole(e.target.value)}>
          {roles.map((r) => (
            <option value={r} key={r}>
              {r.replaceAll('_', ' ')}
            </option>
          ))}
        </select>
      </label>
      <label>
        Shift outlet
        <select value={outletId} onChange={(e) => setOutletId(e.target.value)}>
          {wide && <option value="">Property-wide</option>}
          {allowed.map((o) => (
            <option key={o.id} value={o.id}>
              {nameOf(o.nameI18n)}
            </option>
          ))}
        </select>
      </label>
      {!validScope && (
        <p className="manager-feedback is-warning" role="status">
          Choose an active staff member and an assigned role and outlet scope.
        </p>
      )}
      <div className="manager-form-columns">
        <label>
          Section
          <input name="section" maxLength={80} defaultValue={shift?.section ?? ''} />
        </label>
        <label>
          Floor
          <input name="floor" maxLength={80} defaultValue={shift?.floor ?? ''} />
        </label>
        <label>
          Starts (device time)
          <input
            required
            type="datetime-local"
            value={starts}
            onChange={(e) => setStarts(e.target.value)}
          />
        </label>
        <label>
          Ends (device time)
          <input
            required
            type="datetime-local"
            value={ends}
            onChange={(e) => setEnds(e.target.value)}
          />
        </label>
      </div>
      {invalidTime && (
        <p className="manager-feedback is-error" role="alert">
          Shift duration must be between 15 minutes and 24 hours, with the end after the start.
        </p>
      )}
      {shift && (
        <label>
          Shift status
          <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="scheduled">Scheduled</option>
            <option value="completed">Completed</option>
          </select>
        </label>
      )}
      <label>
        Notes
        <textarea name="notes" maxLength={500} defaultValue={shift?.notes ?? ''} />
      </label>
      {error && (
        <p className="manager-feedback is-error" role="alert">
          {error}
        </p>
      )}
      <footer>
        <button type="button" className="manager-button" disabled={busy} onClick={close}>
          Cancel
        </button>
        <button
          type="submit"
          className="manager-button is-primary"
          disabled={disabled || invalidTime || !validScope || !starts || !ends}
        >
          {shift ? 'Save shift' : 'Schedule shift'}
        </button>
      </footer>
    </form>
  );
}
