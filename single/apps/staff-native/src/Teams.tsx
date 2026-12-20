import { Calibration } from './PrintCentre';
import React, { useEffect, useState } from 'react';
import { AppState, NativeModules, View } from 'react-native';
import { Button, Choice, s, useWork, useFeed, pretty } from './ui';
import { Text } from './locale';
import type { Client } from './client';
import type { Outlet } from './policy';
const names = ['maintenance', 'laundry', 'housekeeping', 'service', 'cashier', 'spa', 'reception'];
export function useDepartmentPrinter(
  client: Client,
  o: Outlet,
  enabled: boolean,
  background: boolean,
) {
  useEffect(() => {
    if (!enabled || !client.profile?.kiosk || client.profile.outletId !== o.id) return;
    let busy = false,
      stopped = false;
    const allowed = () =>
      !stopped &&
      !client.closed &&
      (background || AppState.currentState === 'active') &&
      !client.read(o, 'print-paused');
    async function poll() {
      if (busy || !allowed() || !names.some((t) => client.read(o, 'auto-dept-' + t))) return;
      busy = true;
      try {
        const rows = await client.api('/staff/service-requests?outletId=' + o.id);
        for (const row of rows) {
          if (!allowed()) break;
          const key = 'auto-dept-' + row.team;
          if (
            !client.read(o, key) ||
            row.printed ||
            Date.now() - Date.parse(row.createdAt) > 28800000
          )
            continue;
          try {
            await client.print(o, () => client.servicePrint(o, row.team, row.id, true));
          } catch {
            client.save(o, key, false);
            client.event(o, 'alerts', 'Check department printer · ' + pretty(row.team));
            client.onChange();
          }
        }
      } catch {
        /* Network retry on the next poll. */
      } finally {
        busy = false;
      }
    }
    const timer = setInterval(() => void poll(), 20000);
    void poll();
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [enabled, background, o.id, client]);
}
export function TeamControls({ group: g, lead, crew }: { group: any; lead: boolean; crew: any[] }) {
  const { client, o } = useWork();
  const [days, period] = useState('7');
  const report = useFeed(
    lead ? '/staff/outlets/' + o.id + '/departments/report?days=' + days : '',
    60000,
  );
  const key = 'dept-' + g.team,
    printer = NativeModules.HotelPrinter;
  const id = client.printerKey(o, key),
    thermal = g.paper.endsWith('mm');
  const [width, roll] = useState(0);
  const [probe, inspect] = useState<any>();
  const check = async () => {
    try {
      const size = await printer.rollWidth(id);
      roll(size);
      if (size)
        inspect({
          ...(await printer.hardwareIds(id)),
          status: await printer.printerStatus(id),
          ready: await printer.automaticReady(id),
        });
      else inspect(undefined);
    } catch {
      inspect(undefined);
      roll(0);
    }
  };
  useEffect(() => {
    check();
    const l = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => l.remove();
  }, [id]);
  const system = !thermal || !width || !!client.read(o, 'system-' + key),
    auto = client.read(o, 'auto-' + key);
  const match = width + 'mm' === g.paper;
  return (
    <View style={s.card}>
      <Text style={s.h}>
        {pretty(g.team)} · {g.minutes} min
      </Text>
      <Text style={s.small}>
        {g.paper} ·{' '}
        {system ? 'System print' : g.copies + ' × ' + (width ? width + 'mm' : 'Configure printer')}
        {g.gateway ? ' · Gateway for billable requests' : ''}
      </Text>
      {thermal && probe && (
        <>
          <Text style={s.small}>{probe.status}</Text>
          <Calibration key={'primary' + probe.primary} id={id} check={probe} refresh={check} />
          {!!probe.backup && (
            <Calibration
              key={'backup' + probe.backup}
              id={id}
              check={probe}
              backup
              refresh={check}
            />
          )}
          {g.automatic && !probe.ready && (
            <Text style={s.small}>
              Calibrate each route and enable silent printing for automatic tickets.
            </Text>
          )}
        </>
      )}
      {thermal && (
        <View style={s.row}>
          <Button small light title="Configure printer" onPress={() => printer.settingsFor(id)} />
          <Button
            small
            light
            title={system ? 'Use direct printer' : 'Use system printing'}
            onPress={() => {
              client.save(o, 'system-' + key, !system);
              client.save(o, 'auto-' + key, false);
              client.onChange();
            }}
          />
        </View>
      )}
      {!system && g.automatic && client.profile?.kiosk && client.profile.outletId === o.id && (
        <Button
          small
          disabled={(!match || !probe?.ready) && !auto}
          title={auto ? 'Pause automatic tickets' : 'Enable automatic tickets'}
          onPress={() => {
            client.save(o, 'auto-' + key, !auto);
            client.onChange();
          }}
        />
      )}
      <Button
        light
        title="Print departmental summary"
        onPress={() => client.print(o, () => client.servicePrint(o, g.team))}
      />
      {lead && (
        <>
          <Choice
            label="Performance"
            items={['1', '7', '30', '90'].map((d) => ({ id: d, name: d + ' days' }))}
            value={days}
            set={period}
          />
          {report.status}
          {report.data
            ?.filter((r: any) => r.department.toLowerCase() === g.team)
            .map((r: any) => (
              <View key={r.operator || '-'}>
                <Text style={s.text}>
                  {crew.find((x) => x.id === r.operator)?.name ||
                    (r.operator ? 'Previous staff' : 'Unassigned')}{' '}
                  · {r.completed}/{r.total}
                </Text>
                <Text style={s.small}>
                  {r.minutes ?? '—'} min · {r.escalated} escalated ·{' '}
                  {(r.orderedMinor / 100).toFixed(2)} ordered
                </Text>
              </View>
            ))}
          <Button
            small
            light
            title="Print request history"
            onPress={() =>
              client.print(o, () => client.servicePrint(o, g.team, undefined, false, Number(days)))
            }
          />
        </>
      )}
    </View>
  );
}
export function Assignment({ task, directory }: { task: any; directory: any }) {
  const { client, o, refresh } = useWork();
  const [who, set] = useState(task.assignedStaffId || '-');
  const allowed = directory.teams.find((v: any) => v.team === task.team)?.members;
  return (
    <View style={{ gap: 8 }}>
      <Choice
        label="Assigned to"
        value={who}
        set={set}
        items={[
          { id: '-', name: 'Unassigned' },
          ...directory.crew.filter((m: any) => !allowed?.length || allowed.includes(m.id)),
        ]}
      />
      {who !== (task.assignedStaffId || '-') && (
        <Button
          title="Update assignment"
          small
          onPress={async () => {
            await client.api('/staff/outlets/' + o.id + '/departments/assign', {
              id: task.id,
              previous: task.assignedStaffId,
              staff: who === '-' ? null : who,
            });
            refresh();
          }}
        />
      )}
    </View>
  );
}
