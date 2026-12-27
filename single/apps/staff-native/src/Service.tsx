import { Changes } from './Changes';
import { Review29 } from './Review29';
import { ServiceRegister } from './Desk28';
import { OperationsPanel, RequestProgress } from './Operations27';
import { department } from './pilot25';
import { TeamControls, Assignment } from './Teams';

import { nextStops, workSummary } from './pilot23';
import { AppState } from 'react-native';
import { formats } from './i18n';
import { Text, Alert } from './locale';
import { routeLabel } from './mobile';
import { useLanguage } from './locale';
import { Rows } from './Pages';
import { matches } from './mobile';
import React, { useState } from 'react';
import { Preview, StationTicket } from './PrintCentre';

import { NativeModules, useWindowDimensions, ScrollView, View, Linking } from 'react-native';
import * as Picker from 'expo-image-picker';
import { File } from 'expo-file-system';

import { consentKey } from './safety';
import { Action } from './Action';
import { s, Button, Field, Tabs, Choice, pretty, useFeed, useWork, red } from './ui';
function Chat({ base }: { base: string }) {
  const { data, status } = useFeed(base, 9000);
  return (
    <>
      {status}
      {data?.map((m: any) => (
        <Text key={m.id} style={s.text}>
          {m.senderName} · {m.body}
        </Text>
      ))}
      <Action
        path={base}
        title="Send allergy message"
        fields={[{ key: 'body', label: 'Message' }]}
      />
    </>
  );
}
function Exception({ item, base }: { item: any; base: string }) {
  const { o } = useWork();
  const { data } = useFeed('/staff/outlet/' + o.id + '/replacement-items');
  const [id, set] = useState(''),
    [accepted, accept] = useState('');
  const sub = data?.find((r: any) => r.id === id);
  return (
    <>
      <Action
        path={base + '/delivery-exception'}
        title="Record missing item"
        fields={['reason']}
        body={{ itemId: item.id, type: 'missing' }}
      />
      {data && (
        <Choice
          label="Substitute"
          items={data}
          value={id}
          set={(v) => {
            accept('');
            set(v);
          }}
        />
      )}
      {sub && (
        <>
          <Text style={[s.text, { color: red }]}>
            {sub.name} · Allergens · {sub.allergenTags?.join(', ') || 'none listed'}
          </Text>
          <Button
            light
            title={
              accepted === consentKey(item.id, sub)
                ? 'Guest consent recorded · Undo'
                : 'I disclosed the allergens and the guest agreed'
            }
            onPress={() =>
              accept(accepted === consentKey(item.id, sub) ? '' : consentKey(item.id, sub))
            }
          />
          <Action
            key={consentKey(item.id, sub)}
            disabled={accepted !== consentKey(item.id, sub)}
            title="Confirm substitution"
            path={base + '/delivery-exception'}
            warning={
              'Check with guest · ' +
              sub.name +
              ' · Allergens ' +
              (sub.allergenTags?.join(', ') || 'none listed')
            }
            body={{
              itemId: item.id,
              type: 'substituted',
              substituteOutletMenuItemId: id,
              allergenAcknowledgements: sub.allergenTags,
            }}
            fields={['reason']}
          />
        </>
      )}
    </>
  );
}
function Ticket({ ticket: t, kitchen }: { ticket: any; kitchen: boolean }) {
  const {
    client,
    o,
    online,
    access: { has, task, basic },
    refresh,
  } = useWork();
  const [chat, talk] = useState(false),
    [issue, set] = useState('');
  const root = '/staff/orders/' + t.id,
    mine = t.claimedByStaff === client.user.id;
  const queued = { revision: t.revision, ticket: t.id, number: t.number, before: t.status };
  const location = t.room ?? t.table;
  const full = has('kitchen', 'manager') || task('kitchen.advance'),
    items = has('kitchen', 'bar', 'manager') || task('kitchen.items');
  const deliver = has('runner', 'waiter', 'manager', 'group_admin') || task('runner.deliver');
  async function proof() {
    if (!(await Picker.requestCameraPermissionsAsync()).granted)
      throw Error('Camera permission required');
    const result = await Picker.launchCameraAsync({ quality: 0.6, mediaTypes: ['images'] });
    if (result.canceled) return;
    const file = new File(result.assets[0]!.uri);
    if (!file.size || file.size > 5000000) throw Error('Take a smaller photo.');
    if (client.read(o, 'proof:' + t.id)) throw Error('Review the pending photo in Sync centre.');
    const data = await file.base64();
    client.save(o, 'proof:' + t.id, {
      ticket: t.id,
      number: t.number,
      type: file.type,
      size: file.size,
      data,
    });
    if (file.uri.includes('/cache/'))
      try {
        file.delete();
      } catch {
        /* OS cache cleanup will reclaim the camera file */
      }
    NativeModules.HotelPrinter?.queueWake?.(true);
    if (online) await client.sync(o);
    refresh();
    Alert.alert(
      client.read(o, 'proof:' + t.id)
        ? 'Photo queued · verify upload before completing delivery'
        : 'Delivery photo confirmed',
    );
  }
  return (
    <View style={s.card}>
      <Text style={s.cap}>
        {pretty(t.status)} ·{' '}
        {t.room
          ? 'Room ' + t.room.number
          : t.table
            ? 'Table ' + t.table.label
            : t.locationLabel || 'Outlet pickup'}
      </Text>
      <Text verbatim style={s.h}>
        {t.number}
      </Text>
      {!!(t.placedAt || t.readyAt) && (
        <Text
          style={[
            s.cap,
            { fontSize: 16, lineHeight: 22 },
            Date.now() - Date.parse(t.placedAt || t.readyAt) >
              client.operations.delayMinutes * 60000 && { color: red },
          ]}
        >
          {Math.max(0, Math.floor((Date.now() - Date.parse(t.placedAt || t.readyAt)) / 60000))} min
          elapsed
        </Text>
      )}
      {!!t.scheduledFor && (
        <Text style={s.text}>Scheduled · {new Date(t.scheduledFor).toLocaleString(formats())}</Text>
      )}
      {!!t.routeRank && <Text style={s.text}>{routeLabel(t)}</Text>}
      {t.deliveryExceptions?.map((e: any, i: number) => (
        <Text key={i} style={{ color: red }}>
          {pretty(e.type)} · {e.reason} · {pretty(e.status)}
        </Text>
      ))}
      <Text style={s.small}>
        {[
          t.placedAt || t.readyAt
            ? new Date(t.placedAt || t.readyAt).toLocaleString(formats())
            : null,
          location?.directions,
          t.notes,
        ]
          .filter(Boolean)
          .join(' · ')}
      </Text>
      {location?.mapUrl?.startsWith('https://') && (
        <Button title="Directions" light onPress={() => Linking.openURL(location.mapUrl)} />
      )}
      {t.items.map((i: any) => {
        const a = i.menuItemSnapshot || {},
          station = a.serviceType ? 'Routed to Service Centre' : i.outletMenuItem?.kitchenStation,
          unavailable = !!i.outletMenuItem?.availability86s?.length;
        return (
          <View
            key={i.id}
            style={{ gap: 6, borderTopWidth: 1, borderColor: '#dce4dc', paddingTop: 10 }}
          >
            <Text style={s.text}>
              {i.quantity} × {a.name} · {pretty(i.status)}
            </Text>
            <Text style={s.small}>
              {[
                station,
                a.notes,
                ...(a.modifiers || []).map(
                  (m: any) => (m.qty || 1) + ' × ' + (m.name || m.optionName || m.optionId),
                ),
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
            {t.allergensEnabled !== false &&
              !!(a.allergenTags?.length || a.allergenAcknowledgements?.length) && (
                <Text style={[s.text, { color: red }]}>
                  Allergens ·{' '}
                  {[
                    ...new Set([...(a.allergenTags || []), ...(a.allergenAcknowledgements || [])]),
                  ].join(', ')}
                </Text>
              )}
            {kitchen &&
              items &&
              !a.serviceType &&
              (has('kitchen', 'manager') || task('kitchen.items') || station === 'bar') && (
                <View style={s.row}>
                  {['accepted', 'preparing'].includes(t.status) &&
                    !['done', 'void'].includes(i.status) && (
                      <Action
                        queued={{ ...queued, item: i.id, itemBefore: i.status }}
                        title={i.status === 'preparing' ? 'Item done' : 'Start item'}
                        path={root + '/items/' + i.id + '/status'}
                        method="PATCH"
                        body={{ status: i.status === 'preparing' ? 'done' : 'preparing' }}
                      />
                    )}
                  <Action
                    title={unavailable ? 'Restore item' : 'Mark sold out'}
                    path={'/staff/outlet-menu/' + i.outletMenuItemId + '/86'}
                    method={unavailable ? 'DELETE' : 'POST'}
                    fields={
                      unavailable
                        ? []
                        : [
                            'reason',
                            {
                              key: 'expiresAt',
                              label: 'Optional expiry · ISO date and time',
                              optional: true,
                            },
                          ]
                    }
                    body={(v) => {
                      if (v.expiresAt && !(Date.parse(v.expiresAt) > Date.now()))
                        throw Error('Use a future date and time');
                      return {
                        reason: v.reason,
                        ...(v.expiresAt ? { expiresAt: new Date(v.expiresAt).toISOString() } : {}),
                      };
                    }}
                  />
                </View>
              )}
            {!kitchen && mine && has('runner', 'manager') && (
              <>
                <Button
                  small
                  light
                  title="Item issue"
                  onPress={() => set(issue === i.id ? '' : i.id)}
                />
                {issue === i.id && <Exception item={i} base={root} />}
              </>
            )}
          </View>
        );
      })}
      {kitchen ? (
        <>
          <View style={s.row}>
            {t.mixedStation && <Text style={s.small}>Supervisor handles whole ticket</Text>}
            {full && !t.mixedStation && t.status === 'placed' && (
              <>
                <Action queued={queued} title="Accept" path={root + '/accept'} />
                {has('kitchen', 'manager') && (
                  <Action title="Reject" danger fields={['reason']} path={root + '/reject'} />
                )}
              </>
            )}
            {full && !t.mixedStation && ['accepted', 'preparing'].includes(t.status) && (
              <Action
                queued={queued}
                title={t.status === 'accepted' ? 'Start preparation' : 'Mark ready'}
                method="PATCH"
                path={root + '/status'}
                body={{ status: t.status === 'accepted' ? 'preparing' : 'ready' }}
              />
            )}
            {basic('/kds') && t.allergensEnabled !== false && (
              <Button
                small
                title={client.unread.has(t.id) ? 'New allergy message' : 'Allergy chat'}
                light
                onPress={() => {
                  client.unread.delete(t.id);
                  talk(!chat);
                }}
              />
            )}
            {basic('/kds') &&
              t.items.some(
                (i: any) =>
                  !i.menuItemSnapshot?.serviceType && i.outletMenuItem?.kitchenStation !== 'bar',
              ) && <StationTicket number={t.number} kind="kot" />}
            {basic('/kds') &&
              t.items.some(
                (i: any) =>
                  !i.menuItemSnapshot?.serviceType && i.outletMenuItem?.kitchenStation === 'bar',
              ) && <StationTicket number={t.number} kind="bot" />}
            {basic('/kds') && ['failed', 'dlq'].includes(t.printJob?.status) && (
              <Action title="Retry print" path={root + '/print/retry'} />
            )}
          </View>
          {chat && t.allergensEnabled !== false && <Chat base={root + '/allergy-chat'} />}
        </>
      ) : (
        <>
          {deliver && !t.claimedByStaff && t.status === 'ready' && (
            <Action
              queued={{ ...queued, delivery: true }}
              title="Claim delivery"
              path={root + '/claim'}
            />
          )}
          {deliver && mine && ['ready', 'partial_void'].includes(t.status) && (
            <Action
              queued={{ ...queued, delivery: true }}
              title="On the way"
              path={root + '/out'}
            />
          )}
          {deliver && mine && t.status === 'out_for_delivery' && (
            <>
              {has('runner', 'manager') && (
                <Button
                  light
                  title={
                    t.deliveryProof?.status === 'confirmed'
                      ? 'Photo confirmed'
                      : 'Attach delivery photo'
                  }
                  disabled={t.deliveryProof?.status === 'confirmed'}
                  onPress={proof}
                />
              )}
              <Action
                queued={{ ...queued, delivery: true }}
                disabled={!!client.read(o, 'proof:' + t.id)}
                title="Mark delivered"
                warning={'Confirm the guest received ' + t.number}
                path={root + '/delivered'}
              />
            </>
          )}
        </>
      )}
    </View>
  );
}
export function usePreparation(
  client: import('./client').Client,
  o: import('./policy').Outlet,
  online: boolean,
  permitted: boolean,
  unlockedBackground = false,
) {
  const [prep, setPrep] = useState('');
  const enabled =
    permitted &&
    online &&
    client.profile?.routes.some(
      (r) => r.outletId === o.id && r.prep && r.silent && r.route !== 'receipt',
    );
  React.useEffect(() => {
    if (!enabled) return;
    let cursor = '';
    let stopped = false,
      running = false;
    const active = () =>
      !stopped &&
      !client.paused &&
      !client.closed &&
      Date.now() < client.deadline &&
      (AppState.currentState === 'active' ||
        (unlockedBackground &&
          client.profile?.kiosk === true &&
          client.profile.outletId === o.id &&
          client.read(o, 'background-prep') === true)) &&
      !client.read(o, 'print-paused');
    async function poll() {
      if (running || !active()) return;
      running = true;
      try {
        const response = await client.api(
          '/staff/mobile/printing/' +
            o.id +
            '/preparation?changes=1' +
            (cursor ? '&cursor=' + cursor : ''),
        );
        cursor = response.cursor || '';
        if (!active()) return;
        if (response.blocked) {
          setPrep(response.blocked === 'gateway' ? 'Server gateway active' : 'Printing paused');
          return;
        }
        if (response.jobs.length >= 20) cursor = '';
        let problem = false;
        for (const update of response.updates ?? []) {
          if (!active()) break;
          const route = update.station === 'bar' ? 'bar' : 'kitchen';
          const row = client.profile?.routes.find((r) => r.route === route && r.outletId === o.id);
          if (!row?.prep || !row.silent) continue;
          try {
            const hw = await NativeModules.HotelPrinter.hardwareIds(client.printerKey(o, route));
            if (!hw.verified || (hw.backup && !hw.backupVerified) || !active()) {
              problem = true;
              continue;
            }
            await client.changePrint(o, update, true);
          } catch {
            problem = true;
          }
        }
        for (const job of response.jobs) {
          if (!active()) break;
          const route = job.kind === 'kot' ? 'kitchen' : 'bar';
          const row = client.profile?.routes.find((r) => r.route === route && r.outletId === o.id);
          if (!row?.prep || !row.silent || !['kot', 'bot'].includes(job.kind)) continue;
          const hw = await NativeModules.HotelPrinter.hardwareIds(client.printerKey(o, route));
          if (!hw.verified || (hw.backup && !hw.backupVerified)) {
            problem = true;
            continue;
          }
          if (!active() || client.read(o, 'spool:' + JSON.stringify([o.id, job.kind, job.id])))
            continue;
          await client.print(o, () => client.issue(o, job.id, job.kind, 'print', { prep: true }));
        }
        if (!stopped) setPrep(problem ? 'Check printer calibration' : 'Automatic tickets enabled');
      } catch {
        if (!stopped) setPrep('Review automatic tickets in Sync centre');
      } finally {
        running = false;
      }
    }
    void poll();
    const timer = setInterval(poll, 12000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [enabled, o.id, client, unlockedBackground]);

  return enabled ? prep : '';
}
export function Service({
  kitchen,
  requestsOnly = false,
  requestId,
  clearRequest,
}: {
  kitchen: boolean;
  requestsOnly?: boolean;
  requestId?: string;
  clearRequest?: () => void;
}) {
  const { t } = useLanguage();
  const [previewTicket, showTicket] = useState<{ uri: string; outlet: string }>();
  const [expanded, expand] = useState(false);
  const screenWidth = useWindowDimensions().width;
  const wide = screenWidth >= 700;

  const {
      o,
      access: { has, task, basic },
      initialValue,
      online,
      client,
    } = useWork(),
    base = '/staff/outlet/' + o.id;
  const board = client.read(o, 'kitchen-layout') !== 'list';
  const [, redraw] = useState(0);
  const layout = (enabled: boolean) => {
    client.save(o, 'kitchen-layout', enabled ? 'board' : 'list');
    redraw((v) => v + 1);
  };
  const [tab, set] = useState(requestsOnly ? 'requests' : 'all'),
    [q, search] = useState(initialValue ?? ''),
    [station, choose] = useState(kitchen ? client.profile?.station || 'all' : 'all'),
    [focus, show] = useState('all'),
    [order, sort] = useState(kitchen ? 'old' : 'route');
  const [owner, own] = useState('all');
  const [picked, pick] = useState<string>();
  const ref = requestId || picked;
  const [history, archive] = useState(false);
  const awake = !!client.read(o, 'awake') || !!client.profile?.kiosk;
  const requests = tab === 'requests';
  const groups = useFeed(requests ? '/staff/outlets/' + o.id + '/departments' : '', 60000);
  const summaryFeed = useFeed(
    requests ? '/staff/service-requests/summary?outletId=' + o.id : '',
    60000,
  );
  const [team, chooseTeam] = useState('all');
  const [requestFilter, chooseRequest] = useState('all');
  const { data, status } = useFeed(
    requests
      ? '/staff/service-requests?outletId=' + o.id + (history ? '&status=completed' : '')
      : base + (kitchen ? '/kds' : '/ready-queue'),
    15000,
  );
  const enabled =
    kitchen &&
    basic('/kds') &&
    client.profile?.routes.some((r) => r.outletId === o.id && r.prep && r.silent);
  const [review, setReview] = useState(false);
  const [after, setAfter] = useState('');
  const missed = useFeed(
    enabled && review && online
      ? '/staff/mobile/printing/' +
          o.id +
          '/preparation?review=1' +
          (after ? '&cursor=' + after : '')
      : '',
    30000,
  );
  const pending = client.records(o, kitchen ? 'kds:' : 'delivery:');
  const results = (data || [])
    .map((t: any) =>
      kitchen && station !== 'all'
        ? { ...t, items: t.items.filter((i: any) => i.outletMenuItem?.kitchenStation === station) }
        : t,
    )
    .filter((t: any) =>
      requests && ref
        ? t.id === ref
        : (!requests || team === 'all' || t.team === team) &&
          (!requests || requestFilter === 'all' || requestFilter === t.type) &&
          (!requests ||
            owner === 'all' ||
            (owner === 'open' && t.status === 'open') ||
            (owner === 'mine' && t.assignedStaffId === client.user.id)) &&
          (tab === 'all' ||
            requests ||
            t.status === tab ||
            (tab === 'mine' && t.claimedByStaff === client.user.id)) &&
          (requests ||
            station === 'all' ||
            t.items?.some((i: any) => i.outletMenuItem?.kitchenStation === station)) &&
          (requests ||
            focus === 'all' ||
            (focus === 'issues' && t.deliveryExceptions?.length) ||
            (focus === 'printer' && ['failed', 'dlq'].includes(t.printJob?.status)) ||
            (focus === 'room' && t.room) ||
            (focus === 'table' && t.table) ||
            (focus === 'pickup' && !t.table && !t.room) ||
            (focus === 'allergy' &&
              t.allergensEnabled !== false &&
              t.items?.some(
                (i: any) =>
                  i.menuItemSnapshot.allergenTags?.length ||
                  i.menuItemSnapshot.allergenAcknowledgements?.length,
              ))) &&
          matches(t, q),
    )
    .sort((a: any, b: any) =>
      order === 'route'
        ? (a.routeRank ?? 999) - (b.routeRank ?? 999)
        : (order === 'old' ? 1 : -1) *
          (Date.parse(a.placedAt || a.readyAt) - Date.parse(b.placedAt || b.readyAt)),
    );
  const stops = nextStops<any>(results, client.user.id);
  const summary = workSummary(results, Date.now());
  return (
    <Rows
      data={kitchen && wide && board ? [] : results}
      header={
        <>
          {kitchen && (
            <View style={s.row}>
              <Button
                small
                light={!awake}
                title={awake ? 'Keep screen on · On' : 'Keep screen on'}
                disabled={!!client.profile?.kiosk}
                onPress={() => {
                  client.save(o, 'awake', !awake);
                  client.onChange();
                }}
              />
            </View>
          )}
          {kitchen && basic('/kds') && <Changes key={'changes' + o.id} />}
          {kitchen && basic('/kds') && <Review29 key={o.id} />}
          {previewTicket?.outlet === o.id && (
            <Preview uri={previewTicket.uri} close={() => showTicket(undefined)} />
          )}
          {enabled && (
            <View style={s.card}>
              <Text style={s.small}>
                {client.read(o, 'print-paused') ? 'Printing paused' : client.preparation}
              </Text>
              <Button
                small
                light
                disabled={!online}
                title={review ? 'Close recovery' : 'Review missed tickets'}
                onPress={() => {
                  setReview(!review);
                  setAfter('');
                }}
              />
              {review && (
                <>
                  {missed.status}
                  <Text style={s.small}>
                    Unissued tickets from 10 minutes to 8 hours ago. Check the paper first.
                  </Text>
                  {missed.data?.jobs?.map((job: any) => (
                    <Button
                      key={job.id + job.kind}
                      title={
                        job.number +
                        ' · ' +
                        job.kind.toUpperCase() +
                        ' · ' +
                        new Date(job.placedAt).toLocaleTimeString(formats())
                      }
                      light
                      onPress={() =>
                        Alert.alert('Print missed ticket?', job.number, [
                          { text: 'Cancel' },
                          {
                            text: 'Print',
                            onPress: () => {
                              void client
                                .print(o, () =>
                                  client.issue(o, job.id, job.kind, 'print', { prep: true }),
                                )
                                .then(() => setReview(false))
                                .catch(() => Alert.alert('Check print history'));
                            },
                          },
                        ])
                      }
                    />
                  ))}
                  {missed.data?.jobs?.length === 0 && (
                    <Text style={s.text}>
                      {missed.data.blocked ? 'Printing paused' : 'No missed tickets'}
                    </Text>
                  )}
                  {!!missed.data?.cursor && (
                    <Button small title="Next" onPress={() => setAfter(missed.data.cursor)} />
                  )}
                </>
              )}
            </View>
          )}
          {!requests && (
            <View style={s.row}>
              {summary.stages.map(([state, n]) => (
                <Text key={state} style={s.cap}>
                  {pretty(state)} · {n}
                </Text>
              ))}
              {summary.oldest > 0 && <Text style={s.small}>Oldest · {summary.oldest} min</Text>}
            </View>
          )}
          {!kitchen && !requests && order === 'route' && !!stops.length && (
            <View style={s.card}>
              <Text style={s.h}>Suggested next stops</Text>
              {Array.from(
                new Set<string>(
                  stops.map((r: any) =>
                    r.room
                      ? 'Room ' + r.room.number
                      : r.table
                        ? 'Table ' + r.table.label
                        : r.locationLabel || 'Outlet pickup',
                  ),
                ),
              )
                .slice(0, 4)
                .map((label, i) => (
                  <View key={label} style={s.col}>
                    <Text style={s.text}>
                      {i + 1} · {label}
                    </Text>
                    <Text style={s.small}>
                      {stops
                        .filter(
                          (r: any) =>
                            (r.room
                              ? 'Room ' + r.room.number
                              : r.table
                                ? 'Table ' + r.table.label
                                : r.locationLabel || 'Outlet pickup') === label,
                        )
                        .map((v: any) => v.number)
                        .join(' · ')}
                    </Text>
                  </View>
                ))}
            </View>
          )}
          <View style={s.card}>
            {requests && (
              <View style={{ gap: 10 }}>
                <Text style={s.h}>Service Centre</Text>
                {ref ? (
                  <>
                    <Button
                      title="View all requests"
                      onPress={() => {
                        pick(undefined);
                        clearRequest?.();
                      }}
                    />
                    {!results.length && (
                      <Text style={s.small}>This request is no longer in your queue.</Text>
                    )}
                  </>
                ) : (
                  <>
                    <Button
                      light
                      title={history ? 'View active requests' : 'Completed requests'}
                      onPress={() => archive(!history)}
                    />
                    {groups.data && !history && (
                      <ServiceRegister key={o.id} lead={groups.data.lead} />
                    )}
                    {groups.data?.lead && !history && (
                      <OperationsPanel tasks={data ?? []} select={pick} />
                    )}
                  </>
                )}
                <Text style={s.cap}>
                  Last 24 hours · Completed / requested · Average completion
                </Text>
                {summaryFeed.status}
                {summaryFeed.data?.map((r: any) => (
                  <Text key={r.department} style={s.text}>
                    {r.department} · {r.completed}/{r.total} ·{' '}
                    {r.minutes == null ? '—' : r.minutes + ' min'}
                  </Text>
                ))}
                <Choice
                  label="Department"
                  value={team}
                  set={chooseTeam}
                  items={[
                    { id: 'all', name: 'All departments' },
                    ...(groups.data?.teams ?? []).map((t: any) => ({
                      id: t.team,
                      name: pretty(t.team),
                    })),
                  ]}
                />
                {groups.status}
                {groups.data?.teams
                  .filter((g: any) => g.team === team.toLowerCase())
                  .map((g: any) => (
                    <TeamControls
                      key={o.id + g.team}
                      group={g}
                      lead={groups.data.lead}
                      crew={groups.data.crew}
                    />
                  ))}
              </View>
            )}
            {requests && (
              <Tabs
                value={requestFilter}
                set={chooseRequest}
                items={{
                  all: 'All request types',
                  ...Object.fromEntries(
                    Array.from(
                      new Set<string>((data ?? []).map((r: any) => r.type).filter(Boolean)),
                    )
                      .sort()
                      .map((key) => [key, key.replaceAll('_', ' ')]),
                  ),
                }}
              />
            )}
            {requests && (
              <Tabs
                value={owner}
                set={own}
                items={{ all: 'All requests', open: 'Unclaimed', mine: 'Assigned to me' }}
              />
            )}
            {!requestsOnly && (
              <Tabs
                items={
                  kitchen
                    ? {
                        all: 'All tickets',
                        placed: 'New',
                        accepted: 'Accepted',
                        preparing: 'Preparing',
                      }
                    : basic('/runner')
                      ? { all: 'Delivery', mine: 'Mine', requests: 'Requests' }
                      : { all: 'Delivery', mine: 'Mine' }
                }
                value={tab}
                set={set}
              />
            )}
            <Field
              label="Search"
              placeholder="Order, room, table or item"
              value={q}
              onChangeText={search}
            />
            {!requests && (
              <View style={s.row}>
                <Button
                  small
                  light
                  title={expanded ? 'Hide filters' : 'More filters'}
                  onPress={() => expand(!expanded)}
                />
                {(station !== 'all' ||
                  focus !== 'all' ||
                  order !== (kitchen ? 'old' : 'route')) && (
                  <Button
                    small
                    light
                    title="Reset filters"
                    onPress={() => {
                      choose(client.profile?.lockStation ? client.profile.station! : 'all');
                      show('all');
                      sort(kitchen ? 'old' : 'route');
                    }}
                  />
                )}
              </View>
            )}
            {expanded && !requests && (
              <>
                {!requests && (
                  <>
                    <Tabs
                      value={focus}
                      set={show}
                      items={
                        kitchen
                          ? {
                              all: 'All tickets',
                              allergy: 'Allergy flagged',
                              printer: 'Print issues',
                            }
                          : {
                              all: 'All stops',
                              issues: 'Item issues',
                              room: 'Room',
                              table: 'Table',
                              pickup: 'Pickup',
                            }
                      }
                    />
                    <Tabs
                      value={order}
                      set={sort}
                      items={{
                        old: 'Oldest first',
                        new: 'Newest first',
                        ...(!kitchen ? { route: 'Route' } : {}),
                      }}
                    />
                  </>
                )}
                {kitchen && client.profile?.lockStation && (
                  <Text style={s.cap}>{pretty(station)}</Text>
                )}
                {kitchen && !client.profile?.lockStation && (
                  <Choice
                    label="Station"
                    value={station}
                    set={choose}
                    items={['all', 'hot', 'cold', 'pastry', 'general', 'bar'].map((id) => ({
                      id,
                      name: pretty(id),
                    }))}
                  />
                )}
                {kitchen && (
                  <View style={s.row}>
                    {has('manager', 'property_admin') && (
                      <Action
                        title={o.isAcceptingOrders ? 'Pause outlet' : 'Resume outlet'}
                        path={base + '/pause'}
                        method={o.isAcceptingOrders ? 'POST' : 'DELETE'}
                        fields={o.isAcceptingOrders ? ['reason'] : []}
                        after={() => void client.access().catch(() => {})}
                      />
                    )}
                    {(has('kitchen', 'bar', 'manager', 'property_admin') ||
                      task('kitchen.availability')) && (
                      <>
                        <Action
                          title="Override menu"
                          path={base + '/daypart-override'}
                          method="PATCH"
                          fields={[
                            {
                              key: 'daypart',
                              options: ['all_day', 'breakfast', 'lunch', 'dinner', 'late_night'],
                            },
                            {
                              key: 'expiresAt',
                              label: 'Expires at (UTC)',
                              initial: new Date(Date.now() + 3600000).toISOString(),
                            },
                          ]}
                        />
                        <Action
                          title="Clear override"
                          path={base + '/daypart-override'}
                          method="DELETE"
                        />
                      </>
                    )}
                  </View>
                )}
              </>
            )}
          </View>
          {status}
          {pending.map(({ ref, value: v }) => (
            <View key={ref} style={s.card}>
              <Text style={s.text}>
                {v.number} · {v.title}
              </Text>
              <Text style={s.small}>{v.problem || 'Pending reconnect · not yet applied'}</Text>
              {v.problem && (
                <Button
                  title="Acknowledge and dismiss"
                  onPress={() => {
                    client.save(o, ref);
                    client.onChange();
                  }}
                />
              )}
            </View>
          ))}
          <Text style={s.cap}>
            {results.length} {t('matching')}
          </Text>
          {kitchen && wide && (
            <Button small light title={board ? 'List' : 'Board'} onPress={() => layout(!board)} />
          )}
          {kitchen && wide && board && (
            <ScrollView horizontal>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                {['placed', 'accepted', 'preparing', 'ready'].map((state, index) => {
                  const tickets = results.filter((r: any) => r.status === state);
                  return (
                    <View
                      style={[
                        s.col,
                        {
                          width: Math.max(
                            252,
                            Math.floor(
                              (screenWidth - 96) /
                                (screenWidth >= 1110 ? 4 : screenWidth >= 855 ? 3 : 2),
                            ),
                          ),
                          borderTopWidth: 4,
                          borderColor: ['#9e582a', '#436aad', '#ae841f', '#237e59'][index],
                        },
                      ]}
                      key={state}
                    >
                      <Text style={s.h}>
                        {t(state === 'placed' ? 'New' : pretty(state))} · {tickets.length}
                      </Text>
                      {tickets.map((r: any) => (
                        <Ticket key={r.id} ticket={r} kitchen />
                      ))}
                    </View>
                  );
                })}
              </View>
            </ScrollView>
          )}
        </>
      }
      render={(t) =>
        requests ? (
          <View
            style={[
              s.card,
              { borderLeftWidth: 4, borderLeftColor: t.escalatedAt ? '#c44933' : '#218776' },
            ]}
            key={t.id}
          >
            {t.escalatedAt && <Text style={s.cap}>Escalated</Text>}
            {groups.data?.lead && !t.reviewAt && !history && (
              <Assignment task={t} directory={groups.data} key={t.assignedStaffId || '-'} />
            )}
            <Text style={s.h}>
              {t.team ? pretty(t.team) : department(t.type, t.details)} · {pretty(t.type)} ·{' '}
              {t.locationLabel}
            </Text>
            <Text style={s.text}>
              {t.quantity} {t.details} · {t.status}
            </Text>
            <Text style={s.small}>
              {t.requestedFor
                ? new Date(t.requestedFor).toLocaleString(formats())
                : 'As soon as possible'}{' '}
              · {Math.max(0, Math.floor((Date.now() - Date.parse(t.createdAt)) / 60000))} min ago
            </Text>
            <Button
              small
              light
              title="Preview ticket"
              disabled={!online}
              onPress={() =>
                void client
                  .previewService(o, t.team, t.id)
                  .then((uri) => showTicket({ uri, outlet: o.id }))
                  .catch(() => Alert.alert('Preview unavailable'))
              }
            />
            <Button
              small
              light
              title="Print service ticket"
              onPress={() => client.print(o, () => client.servicePrint(o, t.team, t.id))}
            />
            <Text style={s.cap}>
              {deadlineLabel(t, t.minutes ?? client.operations.delayMinutes)}
            </Text>
            <RequestProgress key={t.id} task={t} directory={groups.data} />
            {t.status === 'open' && (
              <Action title="Claim request" path={'/staff/service-requests/' + t.id + '/claim'} />
            )}
          </View>
        ) : (
          <Ticket ticket={t} kitchen={kitchen} key={t.id} />
        )
      }
    />
  );
}

function deadlineLabel(t: any, minutes: number) {
  const remaining = Math.ceil(
    (Date.parse(t.requestedFor || t.createdAt) +
      (t.requestedFor ? 0 : minutes * 60000) -
      Date.now()) /
      60000,
  );
  return remaining > 0
    ? 'Due in ' + remaining + ' min'
    : 'Needs attention · ' + Math.abs(remaining) + ' min overdue';
}
