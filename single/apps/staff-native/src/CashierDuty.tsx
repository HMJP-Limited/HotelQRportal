import React, { useEffect, useState, useRef, type ReactNode } from 'react';
import { ScrollView, AppState } from 'react-native';
import { Text } from './locale';
import { Button, Field, s } from './ui';
import { type Client, message } from './client';

type Duty = {
  today: string;
  zone: string;
  state: string;
  now: string;
  shift?: { id: string; endsAt: string };
  extension?: { status: string };
  outlets: { name: string; id: string }[];
};
export function CashierDuty({ c, children }: { c: Client; children: ReactNode }) {
  const property = c.user.roles.find((r) => r.role === 'cashier')?.propertyId;
  if (!property || c.user.roles.some((r) => r.role === 'group_admin' || r.role === 'front_desk'))
    return <>{children}</>;
  return (
    <DutyGate key={c.user.id + property} c={c} property={property}>
      {children}
    </DutyGate>
  );
}
function DutyGate({ c, property, children }: { c: Client; property: string; children: ReactNode }) {
  const path = '/staff/properties/' + property + '/shift-duty';
  const [d, set] = useState<Duty>(),
    [day, date] = useState(''),
    [site, select] = useState(''),
    [until, end] = useState(''),
    [note, reason] = useState(''),
    [error, tell] = useState(''),
    [busy, wait] = useState(false);
  const [plan, preview] = useState<{ startsAt: string; endsAt: string }>();
  const version = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function update(data: Duty) {
    clearTimeout(timer.current);
    set(data);
    if (data.state === 'active' && data.shift) {
      const left = Date.parse(data.shift.endsAt) - Date.parse(data.now);
      timer.current = setTimeout(
        () => {
          set(undefined);
          void load();
        },
        Math.max(1, left),
      );
    }
  }
  async function load() {
    const current = ++version.current;
    try {
      const result = await c.api(path);
      if (current === version.current) update(result);
    } catch {
      if (current === version.current) set(undefined);
    }
  }
  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 10000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void load();
    });
    return () => {
      version.current++;
      clearInterval(id);
      clearTimeout(timer.current);
      sub.remove();
    };
  }, [path]);
  if (d?.state === 'active' && d.shift) return <>{children}</>;
  const outlets = d?.outlets.filter((o) => c.outlets.some((site) => site.id === o.id)) ?? [];
  const outletId = site || outlets[0]?.id;
  async function submit(extend = false) {
    if (!d || busy) return;
    wait(true);
    tell('');
    try {
      const params = { outletId, day: day || d.today };
      if (extend && d.shift)
        update(
          await c.api(path + '/' + d.shift.id + '/extensions', {
            requestedEnd: until,
            reason: note,
          }),
        );
      else if (!plan) preview(await c.api(path + '/preview', params));
      else
        update(
          await c.api(path + '/start', { ...params, startsAt: plan.startsAt, endsAt: plan.endsAt }),
        );
    } catch (e) {
      tell(message(e));
      preview(undefined);
    } finally {
      wait(false);
    }
  }
  return (
    <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
      <Text style={s.h}>Cashier shift</Text>
      {!d ? (
        <Text style={s.text}>Connect and sign in online to verify your shift.</Text>
      ) : (
        <>
          {d.state === 'ended' && (
            <Text style={s.text}>
              Shift ended ·{' '}
              {d.extension?.status === 'pending'
                ? 'Extension awaiting approval'
                : 'Start a new shift or request an extension.'}
            </Text>
          )}
          {outlets.map((o) => (
            <Button
              key={o.id}
              title={o.name}
              light={o.id !== outletId}
              onPress={() => {
                select(o.id);
                preview(undefined);
              }}
            />
          ))}
          <Field
            label="Shift start date (YYYY-MM-DD)"
            value={day || d.today}
            onChangeText={(v) => {
              date(v);
              preview(undefined);
            }}
          />
          {plan && (
            <Text style={s.text}>
              {[plan.startsAt, plan.endsAt]
                .map((t) => new Date(t).toLocaleString('en-GB', { timeZone: d.zone }))
                .join(' – ')}{' '}
              · {d.zone}
            </Text>
          )}
          <Button
            disabled={busy || !outletId}
            title={plan ? 'Start shift' : 'Preview shift hours'}
            onPress={() => submit()}
          />
          {d.state === 'ended' && d.extension?.status !== 'pending' && (
            <>
              <Field
                label={'End in ' + d.zone + ' (YYYY-MM-DDTHH:mm)'}
                value={until}
                onChangeText={end}
              />
              <Field label="Reason" value={note} onChangeText={reason} />
              <Button title="Request extension" disabled={busy} onPress={() => submit(true)} />
            </>
          )}
        </>
      )}
      {!!error && (
        <Text accessibilityRole="alert" style={s.text}>
          {error}
        </Text>
      )}
      <Button title="Refresh" light onPress={load} />
      <Button title="Sign out" light onPress={() => c.close()} />
    </ScrollView>
  );
}
