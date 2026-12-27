import { OfflineHealth } from './Desk28';
import React, { useState } from 'react';
import { Image, NativeModules, View } from 'react-native';
import * as Picker from 'expo-image-picker';
import { File } from 'expo-file-system';
import { Button, Choice, Field, pretty, s, useFeed, useWork } from './ui';
import { Text } from './locale';
import { Action } from './Action';
import * as push from './push';

export function PreShift() {
  const { client, o, online } = useWork();
  const [results, set] = useState<string[]>([]);
  async function test() {
    const checks = [online ? 'Connected' : 'Offline · reconnect before service'];
    const device = NativeModules.HotelPrinter;
    const groups = online
      ? await client.api('/staff/outlets/' + o.id + '/departments').catch(() => null)
      : null;
    for (const route of [
      'receipt',
      'kitchen',
      'bar',
      ...(groups?.teams ?? []).map((t: any) => 'dept-' + t.team),
    ]) {
      const id = client.printerKey(o, route);
      try {
        const width = await device.rollWidth(id);
        if (!width) {
          if (route === 'receipt' || client.read(o, 'auto-' + route))
            checks.push(pretty(route) + ' · Check system printer');
          continue;
        }
        const state = await device.printerStatus(id);
        const ok = await device.automaticReady(id);
        const standby = await device.checkBackup(id).catch(() => null);
        if (standby && standby !== 'No backup')
          checks.push(pretty(route) + ' · Backup · ' + standby);
        checks.push(
          pretty(route) +
            ' · ' +
            width +
            ' mm · ' +
            state +
            ' · ' +
            (ok ? 'Calibrated' : 'Check silent mode and calibration'),
        );
      } catch {
        checks.push(pretty(route) + ' · Check printer');
      }
    }
    checks.push(
      (await push.permission().catch(() => false))
        ? 'Notifications permitted'
        : 'Check notification permission',
    );
    checks.push(
      client.jobs(o).length +
        ' queued orders · ' +
        client.records(o, 'review-print:').length +
        ' prints to review',
    );
    client.save(o, 'preflight', { at: Date.now(), checks });
    set(checks);
  }
  React.useEffect(() => {
    void test().catch(() => set(['Retry equipment checks']));
  }, [o.id, online]);
  return (
    <View style={s.col}>
      <OfflineHealth />
      <Button light title="Run pre-shift checks" onPress={test} />
      {results.map((r, i) => (
        <Text key={i} style={s.small}>
          {r}
        </Text>
      ))}
    </View>
  );
}
export function OperationsPanel({ tasks, select }: { tasks: any[]; select: (id: string) => void }) {
  const { client, o, access } = useWork();
  const [days, change] = useState('7');
  const { data, status } = useFeed(
    '/staff/outlets/' + o.id + '/departments/dashboard?days=' + days,
    30000,
  );
  const actions = useFeed('/staff/property/' + o.propertyId + '/manager-actions', 30000);
  const incidents = tasks.filter((r) => r.reviewAt || r.escalatedAt);
  const pending = (actions.data || []).filter(
    (a: any) => a.order?.outletId === o.id && a.status === 'pending',
  );
  const [expanded, show] = useState(false);
  const issues = (data?.fleet || []).filter((x: any) => x.state !== 'ready');
  return (
    <View style={s.card}>
      <Text style={s.h}>Supervisor review</Text>
      <Text style={s.small}>
        {incidents.length} service alerts · {pending.length} adjustments · {issues.length} printer
        alerts
      </Text>
      <Text style={s.small}>
        {client.records(o, 'pending-card:').length} pending cards ·{' '}
        {client.jobs(o).filter((j) => j.problem).length} sync conflicts ·{' '}
        {client.records(o, 'review-print:').length} prints to check on this device
      </Text>
      <Button
        small
        light
        title={expanded ? 'Hide details' : 'Review approvals and equipment'}
        onPress={() => show(!expanded)}
      />
      {expanded && (
        <>
          {actions.status}
          {incidents.map((r) => (
            <Button
              small
              light
              key={r.id}
              title={
                pretty(r.team) +
                ' · ' +
                r.locationLabel +
                ' · ' +
                (r.reviewAt ? 'Review' : 'Overdue')
              }
              onPress={() => select(r.id)}
            />
          ))}
          {pending.map((r: any) => (
            <View key={r.id} style={s.card}>
              <Text style={s.text}>
                {r.order.number} · {pretty(r.action)} · {r.order.currency}{' '}
                {(r.amountMinor / 100).toFixed(2)}
              </Text>
              <Text style={s.small}>{r.reason}</Text>
              {access.has('property_admin') &&
                r.requestedBy !== client.user.id &&
                ['approve', 'reject'].map((d) => (
                  <Action
                    key={d}
                    path={'/staff/manager-actions/' + r.id + '/' + d}
                    title={pretty(d)}
                    fields={['reason']}
                  />
                ))}
            </View>
          ))}
          {status}
          <Text style={s.h}>Printer fleet</Text>
          {data?.fleet.map((f: any) => (
            <Text style={s.text} key={f.station + ':' + f.team}>
              {pretty(f.team)} · {f.station} · {pretty(f.state)} ·{' '}
              {new Date(f.checked).toLocaleTimeString()}
            </Text>
          ))}
          {data && !data.fleet.length && (
            <Text style={s.small}>No automatic department printers reporting</Text>
          )}
          <Choice
            label="Service reconciliation"
            value={days}
            set={change}
            items={['1', '7', '30', '90', '365'].map((id) => ({ id, name: id + ' days' }))}
          />
          {data?.revenue.map((r: any) => (
            <View style={s.col} key={r.team + r.currency}>
              <Text style={s.text}>
                {pretty(r.team)} · {r.currency} {(r.covered / 100).toFixed(2)} /{' '}
                {(r.ordered / 100).toFixed(2)}
              </Text>
              <View style={{ height: 7, borderRadius: 5, backgroundColor: '#899b9e44' }}>
                <View
                  style={{
                    height: 7,
                    borderRadius: 5,
                    backgroundColor: '#279c7a',
                    width: ((r.ordered > 0 ? Math.min(100, (100 * r.covered) / r.ordered) : 0) +
                      '%') as `${number}%`,
                  }}
                />
              </View>
              <Text style={s.small}>{r.unresolved} lines to reconcile</Text>
            </View>
          ))}
          <Text style={s.small}>
            Service lines on fully settled orders / ordered value. Review partial payments, refunds
            and room postings in Finance.
          </Text>
        </>
      )}
    </View>
  );
}
export function RequestProgress({ task: r, directory: d }: { task: any; directory: any }) {
  const { client, o, refresh, online } = useWork();
  const base = '/staff/outlets/' + o.id + '/departments';
  const [expanded, show] = useState(false),
    [photo, picture] = useState(''),
    [note, write] = useState(''),
    [route, choose] = useState('');
  const history = useFeed(expanded && online ? base + '/history/' + r.id : '');
  const mine = r.assignedStaffId === client.user.id;
  const approval = d?.teams?.find((x: any) => x.team === r.team)?.approval;
  const decide = async (action: string) => {
    await client.api(base + '/decision', {
      id: r.id,
      action,
      ...(action === 'route' ? { team: route } : {}),
    });
    refresh();
  };
  return (
    <View style={s.col}>
      {r.receivedAt && <Text style={s.small}>Guest confirmed receipt</Text>}
      {!!r.completionNote && <Text style={s.text}>{r.completionNote}</Text>}
      <Button
        small
        light
        title={expanded ? 'Hide details' : 'Service history'}
        onPress={() => show(!expanded)}
      />
      {expanded && (
        <>
          {history.status}
          {history.data?.events.map((e: any, i: number) => (
            <Text key={i} style={s.small}>
              {new Date(e.createdAt).toLocaleString()} · {pretty(e.action)} · {e.name || 'Hotel'}
            </Text>
          ))}
          {history.data?.photo && (
            <Image
              style={{ width: '100%', height: 210 }}
              resizeMode="contain"
              source={{ uri: 'data:image/jpeg;base64,' + history.data.photo }}
            />
          )}
          {d?.lead &&
            r.status === 'open' &&
            d.teams.some((v: any) => v.team !== r.team && v.team !== 'cashier') &&
            !r.paid &&
            !r.printed &&
            r.type !== 'bill' && (
              <>
                <Choice
                  label="Transfer to department"
                  value={route}
                  set={choose}
                  items={[
                    { id: '', name: 'Choose a team' },
                    ...d.teams
                      .filter((t: any) => t.team !== r.team && t.team !== 'cashier')
                      .map((t: any) => ({ id: t.team, name: pretty(t.team) })),
                  ]}
                />
                <Button
                  small
                  title="Transfer request"
                  disabled={!online || !route}
                  onPress={() => decide('route')}
                />
              </>
            )}
        </>
      )}
      {r.reviewAt ? (
        <>
          <Text style={s.cap}>Supervisor review</Text>
          {d?.lead && !mine && (
            <>
              <Button
                title="Approve completion"
                disabled={!online}
                onPress={() => decide('approve')}
              />
              <Button
                light
                title="Return to team"
                disabled={!online}
                onPress={() => decide('return')}
              />
            </>
          )}
        </>
      ) : (
        mine &&
        r.status === 'claimed' && (
          <>
            <Field label="Completion note" value={note} maxLength={300} onChangeText={write} />
            <Text style={s.small}>
              Photograph the work only. Avoid guests and personal details. Photos expire after seven
              days.
            </Text>
            <Button
              light
              small
              title={photo ? 'Remove photo' : 'Attach service photo'}
              onPress={async () => {
                if (photo) {
                  picture('');
                  return;
                }
                if (!(await Picker.requestCameraPermissionsAsync()).granted)
                  throw Error('Camera permission required');
                const result = await Picker.launchCameraAsync({
                  quality: 0.25,
                  mediaTypes: ['images'],
                });
                if (result.canceled) return;
                const file = new File(result.assets[0]!.uri);
                try {
                  if (!file.size || file.size > 635000) throw Error('Take a smaller photo.');
                  picture(await file.base64());
                } finally {
                  if (file.uri.includes('/cache/')) file.delete();
                }
              }}
            />
            {!!photo && (
              <Image
                source={{ uri: 'data:image/jpeg;base64,' + photo }}
                style={{ width: '100%', height: 135 }}
                resizeMode="contain"
              />
            )}
            <Button
              disabled={!online}
              title={approval ? 'Send for approval' : 'Complete service'}
              onPress={async () => {
                await client.api('/staff/service-requests/' + r.id + '/complete', {
                  note: note.trim() || undefined,
                  photo: photo || undefined,
                });
                picture('');
                write('');
                refresh();
              }}
            />
          </>
        )
      )}
    </View>
  );
}
