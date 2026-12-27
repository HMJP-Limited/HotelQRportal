import { availableOperators, canDispatch, printDisposition } from './pilot27';
import { Calibration } from './PrintCentre';
import React, { useEffect, useState } from 'react';
import { DeviceEventEmitter, AppState, NativeModules, View } from 'react-native';
import { Field, Button, Choice, s, useWork, useFeed, pretty } from './ui';
import { Text } from './locale';
import type { Client } from './client';
import type { Outlet } from './policy';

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
      !client.paused &&
      Date.now() < client.deadline &&
      (background || AppState.currentState === 'active') &&
      !client.read(o, 'print-paused');

    let lastPulse = 0;
    async function poll() {
      if (busy || !allowed()) return;
      busy = true;
      try {
        const path = '/staff/outlets/' + o.id + '/departments';
        const { teams } = await client.api(path);
        for (const team of teams) {
          if (!allowed()) return;
          const route = 'dept-' + team.team;
          const subscribed = client.read(o, 'auto-' + route);
          if (subscribed && !client.read(o, 'watch-' + route))
            client.save(o, 'watch-' + route, true);
        }
        if (Date.now() - lastPulse > 55000) {
          lastPulse = Date.now();
          for (const team of teams) {
            if (!allowed()) return;
            const route = 'dept-' + team.team;
            if (!client.read(o, 'watch-' + route)) continue;
            let state = 'paused';
            if (client.read(o, 'auto-' + route) && team.automatic) {
              const device = client.printerKey(o, route);
              try {
                const driver = NativeModules.HotelPrinter;
                state =
                  (await driver.rollWidth(device)) + 'mm' !== team.paper
                    ? 'paper'
                    : (await driver.automaticReady(device))
                      ? 'ready'
                      : 'calibrate';
                if (
                  state === 'ready' &&
                  /offline|error|failed|disconnected|unavailable/i.test(
                    await driver.printerStatus(device),
                  )
                )
                  state = 'inspect';
              } catch {
                state = 'inspect';
              }
            }
            await client
              .api(path + '/pulse', {
                team: team.team,
                station: client.profile?.name.slice(0, 80) || 'Android',
                state,
              })
              .catch(() => {});
          }
        }
        if (!teams.some((t: any) => t.automatic && client.read(o, 'auto-dept-' + t.team))) return;
        const rows = await client.api('/staff/service-requests?outletId=' + o.id);
        for (const row of rows) {
          if (!allowed()) break;
          const key = 'auto-dept-' + row.team;
          const recovery = 'retry-' + key;
          const prev = client.read(o, recovery);
          if (
            !client.read(o, key) ||
            (prev && prev.until > Date.now()) ||
            !canDispatch(
              row,
              teams.find((t: any) => t.team === row.team),
            )
          )
            continue;
          try {
            await client.print(o, () => client.servicePrint(o, row.team, row.id, true));
            if (prev) client.save(o, recovery, null);
          } catch (error) {
            const action = printDisposition(error);
            if (action === 'skip') continue;
            const count = (prev?.count ?? 0) + 1;
            client.save(o, recovery, {
              count,
              until: Date.now() + Math.min(300000, 20000 * 2 ** Math.min(4, count - 1)),
            });
            if (action === 'inspect') {
              client.save(o, key, false);
              lastPulse = 0;
            }
            if (count === 1 || action === 'inspect') {
              client.event(
                o,
                'alerts',
                (action === 'inspect' ? 'Check department printer · ' : 'Waiting to retry · ') +
                  pretty(row.team),
              );
              client.onChange();
            }
          }
        }
      } catch {
        /* Network retry on the next poll. */
      } finally {
        busy = false;
      }
    }
    const wake = DeviceEventEmitter.addListener('staffQueueWake', () => void poll());
    const focus = AppState.addEventListener('change', (state) => {
      if (state === 'active') void poll();
    });
    const timer = setInterval(() => void poll(), 20000);
    void poll();
    return () => {
      stopped = true;
      wake.remove();
      focus.remove();
      clearInterval(timer);
    };
  }, [enabled, background, o.id, client]);
}
export function TeamControls({ group: g, lead, crew }: { group: any; lead: boolean; crew: any[] }) {
  const { client, o } = useWork();
  const [days, period] = useState('7'),
    [page, nextPage] = useState(1);
  const report = useFeed(
    lead ? '/staff/outlets/' + o.id + '/departments/report?days=' + days : '',
    60000,
  );
  const key = 'dept-' + g.team,
    printer = NativeModules.HotelPrinter;
  const id = client.printerKey(o, key),
    thermal = g.paper.endsWith('mm');
  const [width, roll] = useState(0);
  const equipmentKey = 'equipment-' + key;
  const [model, setModel] = useState<string>(() => client.read(o, equipmentKey)?.model ?? '');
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
      <Field
        label="Printer model"
        maxLength={70}
        value={model}
        onChangeText={setModel}
        onEndEditing={(event) =>
          client.save(o, equipmentKey, {
            model: event.nativeEvent.text.trim(),
            width,
            checkedAt: Date.now(),
            ready: !!probe?.ready,
          })
        }
      />
      <Text style={s.small}>
        {g.paper} ·{' '}
        {system ? 'System print' : g.copies + ' × ' + (width ? width + 'mm' : 'Configure printer')}
        {g.gateway ? ' · Gateway for billable requests' : ''}
      </Text>
      <View style={s.row}>
        <Button
          small
          light
          title="Previous"
          disabled={page === 1}
          onPress={() => nextPage(page - 1)}
        />
        <Text style={s.small}>
          {(page - 1) * 500 + 1} – {page * 500}
        </Text>
        <Button
          small
          light
          title="Next"
          disabled={page >= 10000}
          onPress={() => nextPage(page + 1)}
        />
      </View>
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
        title={'Print departmental summary · ' + page}
        onPress={() =>
          client.print(o, () => client.servicePrint(o, g.team, undefined, false, 0, page))
        }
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
            title={'Print request history · ' + page}
            onPress={() =>
              client.print(o, () =>
                client.servicePrint(o, g.team, undefined, false, Number(days), page),
              )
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

  return (
    <View style={{ gap: 8 }}>
      <Choice
        label="Assigned to"
        value={who}
        set={set}
        items={[{ id: '-', name: 'Unassigned' }, ...availableOperators(directory, task.team)]}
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
