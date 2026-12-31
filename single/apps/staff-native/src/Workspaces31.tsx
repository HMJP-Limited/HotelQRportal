import { ReceptionDeskScreen } from './ReceptionDesk';
import { deskNames } from '../../../packages/contracts/src/team-desks';
import { permittedDesk, teamLabels } from './teams34';
import { TeamDesk } from './TeamDesk34';
import { HotelControls } from './HotelControls';
import { PageTasks } from './PageTasks';
import { reportTypes, fields, type ReportType } from '../../staff/src/desktop/summary-document';
import { fromByteArray } from 'base64-js';
import React, { useState, useContext, createContext } from 'react';
import { View } from 'react-native';
import { Text, Alert } from './locale';
import { Button, Field, Choice, Sheet, s, useFeed, useWork, money, pretty } from './ui';
import { Action, Details } from './Action';
import { Transactions } from './Register31';
import { Breakfast, ReportSlip } from './Breakfast31';
import { SplitBoard, useReceiver } from './Split31';
import { CountSheet, prepared } from './CountSheet';
import { Stores } from './Stores31';
import { ShiftReady } from './ShiftReady32';
import { OfflineTill } from './Till31';
import { paymentNames } from './pilot31';
const Receiver = createContext<ReturnType<typeof useReceiver> | null>(null);
export function StationReceiver({ children }: { children: React.ReactNode }) {
  const board = useReceiver();
  return <Receiver.Provider value={board}>{children}</Receiver.Provider>;
}
export function Workspaces({ search }: { search: string }) {
  const { o, access, online, client } = useWork(),
    [tab, show] = useState('');
  const b = useContext(Receiver)!;
  const hotel = o.propertyId;
  const [action, route] = useState<{ hotel: string; kind: string; booking: string }>();
  const controls = useFeed(
    online &&
      !client.profile?.lockStation &&
      access.roles.some((r) => r.propertyId === hotel && !r.outletId)
      ? '/staff/hotel-controls'
      : '',
    60000,
  ).data?.some((p: any) => p.id === hotel);
  const breakfast = useFeed(online ? '/staff/breakfast/' + hotel + '/access' : '', 60000);
  const sku = useFeed(online ? '/staff/sku/properties' : '', 60000).data?.find(
    (p: any) => p.id === hotel,
  );
  const options = useFeed(online ? '/staff/transactions/' + o.id : '', 60000).data;
  const reviewOwner =
    online &&
    access.has('waiter', 'cashier', 'manager', 'property_admin', 'accountant', 'front_desk');
  const pendingOwner =
    useFeed(reviewOwner ? ownerPath + hotel + '?view=inbox' : '', 60000).data?.entries?.filter(
      (r: any) => r.outletId === o.id && r.attention,
    ).length || 0;
  const actions: Record<string, React.ReactNode> = {
    'Mobile access': (
      <View style={s.card}>
        <Text style={s.h}>Access at {o.nameI18n.en}</Text>
        <Text style={s.small}>
          Web and mobile permissions follow your assignment. Network access is required for
          approvals, payment verification and posting inventory.
        </Text>
        {access.pages.map((page) => (
          <Text key={page.to} style={s.text}>
            {page.label} ·{' '}
            {page.to === '/assisted-orders'
              ? 'Unpaid drafts with offline PIN'
              : ['/kds', '/runner', '/assisted-orders/table-checks'].includes(page.to)
                ? 'Recent cached view when available'
                : 'Online'}
          </Text>
        ))}
        <Text style={s.small}>
          {prepared(client, o)
            ? 'Offline count list available'
            : 'Prepare counts online before going offline'}
        </Text>
      </View>
    ),
    'Physical worksheet': !client.profile?.lockStation &&
      (online ? sku?.inventory : !!prepared(client, o)) && <CountSheet key={o.id} />,
    'Shift readiness': access.pages.some((p) => p.to === '/assisted-orders') && (
      <ShiftReady open={show} />
    ),
    'Approval centre': (reviewOwner || !!options?.reviews?.length) && (
      <>
        {reviewOwner && (
          <Button
            title={'Owner & director · ' + pendingOwner}
            onPress={() => show('Owner & director')}
          />
        )}
        {!!options?.reviews?.length && (
          <Button
            title={'Transactions · ' + options.reviews.length}
            onPress={() => show('Transactions')}
          />
        )}
      </>
    ),
    Reception: !client.profile?.lockStation &&
      (access.task('reception.view') ||
        access.roles.some(
          (r) =>
            r.propertyId === hotel &&
            !r.outletId &&
            ['front_desk', 'group_admin', 'property_admin'].includes(r.role),
        )) && (
        <ReceptionDeskScreen
          key={hotel + client.user.id}
          controls={(a) => {
            route(a ? { hotel, ...a } : undefined);
            show('Hotel controls');
          }}
        />
      ),
    'Hotel controls': controls && (
      <HotelControls key={hotel} action={action?.hotel === hotel ? action : undefined} />
    ),
    'Page access': online &&
      !client.profile?.lockStation &&
      access.roles.some(
        (r) => r.propertyId === o.propertyId && r.role === 'group_admin' && !r.outletId,
      ) && <PageTasks />,
    'My shifts': online && <Schedules />,
    Breakfast: breakfast.data?.view && <Breakfast />,
    'Split orders': b.enabled && <SplitBoard board={b} />,
    Transactions: !!(options?.options?.length || options?.reviews?.length) && <Transactions />,
    'Owner & director': online &&
      access.has('waiter', 'cashier', 'manager', 'property_admin', 'accountant', 'front_desk') && (
        <Owners />
      ),
    'Offline till': access.has('cashier') &&
      !!(client.profile?.cash || client.read(o, 'finance-shift')) && <OfflineTill />,
    'SKU & barcodes': sku && <Stores inventory={false} />,
    'Store & inventory': sku?.inventory && <Stores inventory />,
  };
  if (online)
    for (const id of deskNames)
      if (permittedDesk(id, access, hotel, !!client.profile?.lockStation))
        actions[teamLabels[id]] = (
          <TeamDesk key={o.id + id} id={id} open={show} available={(k) => !!actions[k]} />
        );
  const labels = Object.keys(actions).filter(
    (k) => actions[k] && k.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const pending = b.list.filter(
    (t) => t.destination === o.id && t.work && t.stage === 'waiting',
  ).length;
  return (
    <>
      {!!labels.length && (
        <View style={s.card}>
          <Text style={s.cap}>Shift tools · {o.nameI18n.en}</Text>
          <View style={s.row}>
            {labels.map((k) => (
              <Button
                key={k}
                small
                light
                flex
                title={
                  k +
                  (k === 'Approval centre'
                    ? ' · ' + (pendingOwner + (options?.reviews?.length ?? 0))
                    : k === 'Split orders' && pending
                      ? ' · ' + pending
                      : k === 'Transactions' && options?.reviews.length
                        ? ' · ' + options.reviews.length
                        : '')
                }
                onPress={() => show(k)}
              />
            ))}
          </View>
        </View>
      )}
      {actions[tab] && (
        <Sheet
          title={tab}
          close={() => {
            route(undefined);
            show('');
          }}
        >
          {actions[tab]}
        </Sheet>
      )}
    </>
  );
}
function Schedules() {
  const { o, client } = useWork(),
    [start, setStart] = useState(''),
    [end, setEnd] = useState(''),
    [from, setFrom] = useState(''),
    [until, setUntil] = useState(''),
    [period, pick] = useState<any>(),
    [mode, choose] = useState('mine'),
    [variant, select] = useState<ReportType>('full');
  const { data, status } = useFeed('/staff/properties/' + o.propertyId + '/my-shifts', 30000);
  const site = data?.outlets.find((x: any) => x.id === o.id);
  const opt = useFeed('/staff/pos-summary/options').data?.find((v: any) => v.id === o.id);
  const path =
    period && opt
      ? '/staff/pos-summary?site=' +
        o.id +
        '&print=1&mode=' +
        mode +
        '&start=' +
        period.day +
        '&end=' +
        (period.end || period.day) +
        (period.from ? '&startTime=' + period.from + '&endTime=' + period.to : '')
      : '';
  const { data: r, status: loading } = useFeed(path);
  async function issue(format: 'print' | 'pdf' | 'xlsx') {
    const kind = format === 'xlsx' ? 'full' : variant;
    const issued = await client.api(path + '&issue=' + format + '&variant=' + kind);
    const { documentPdf, sheet } = await import('../../staff/src/desktop/summary-document');
    const data =
      format === 'xlsx' ? await sheet(issued) : await documentPdf(issued, kind, issued.paper);
    const ext = format === 'xlsx' ? 'xlsx' : 'pdf';
    const uri = 'data:application/' + ext + ';base64,' + fromByteArray(new Uint8Array(data));
    if (format !== 'print') {
      await client.output(uri, true, ext);
      return;
    }
    await client.print(o, async () => {
      await client.extra(
        o,
        'summary',
        mode + '-' + period.day + '-' + kind,
        uri,
        ['a4', 'a5', 'letter'].includes(issued.paper),
        issued.zone,
        issued.marked,
      );
    });
  }
  const unavailable = variant === 'pending' && r?.bills?.some((b: any) => b.due === undefined);
  return (
    <>
      {status}
      {site && (
        <>
          <Text style={s.h}>
            {site.name} · {data.zone}
          </Text>
          {site.current && <Text style={s.h}>On shift · {site.current.name}</Text>}
          {!!site.off.length && <Text style={s.small}>Days off · {site.off.join(', ')}</Text>}
          {!!site.ambiguous.length && (
            <Text style={s.text}>Schedule needs review · {site.ambiguous.join(', ')}</Text>
          )}
          {opt && (
            <Choice
              label="Report scope"
              value={mode}
              set={choose}
              items={[
                { id: 'mine', name: 'My activity' },
                ...(!client.profile?.outletId ? [{ id: 'mine_all', name: 'All my outlets' }] : []),
                ...(opt.finance ? [{ id: 'outlet', name: 'Whole outlet' }] : []),
              ]}
            />
          )}
          <View style={s.card}>
            <Text style={s.h}>Custom period</Text>
            <Field label="Start date · YYYY-MM-DD" value={start} onChangeText={setStart} />
            <Field label="End date · YYYY-MM-DD" value={end} onChangeText={setEnd} />
            <Field label="From · HH:mm" value={from} onChangeText={setFrom} />
            <Field label="Until · HH:mm" value={until} onChangeText={setUntil} />
            <Button
              small
              light
              title="Apply period"
              onPress={() => {
                const date = (v: string) =>
                  /^\d{4}-\d\d-\d\d$/.test(v) &&
                  Number.isFinite(Date.parse(v)) &&
                  new Date(v).toISOString().startsWith(v);
                const time = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
                if (
                  !date(start) ||
                  !date(end || start) ||
                  (end && end < start) ||
                  ((from || until) && (!time(from) || !time(until) || from === until))
                )
                  throw Error('Enter a valid date range');
                pick({ day: start, end: end || start, from, to: until });
              }}
            />
          </View>
          <Button small light title="Today" onPress={() => pick({ day: data.today })} />
          {[site.previous, site.current, ...site.periods]
            .filter((v, i, all) => v && all.findIndex((p) => p?.start === v.start) === i)
            .map((v: any) => (
              <Button
                small
                light={period?.start !== v.start}
                key={v.start}
                title={
                  v.name +
                  ' · ' +
                  v.day +
                  ' · ' +
                  v.from +
                  ' – ' +
                  v.to +
                  (v.to < v.from ? ' (+1 day)' : '')
                }
                onPress={() => pick(v)}
              />
            ))}
        </>
      )}
      {loading}
      {r && (
        <View style={s.card}>
          <Text style={s.h}>
            {r.totals.orders} orders · {r.totals.cancelled} cancelled
          </Text>
          {fields(r).map(([label, v]) => (
            <Text key={label} style={s.text}>
              {label} · {money(v, r.currency)}
            </Text>
          ))}
          <Choice
            label="Shift report"
            value={variant}
            set={(v) => select(v as ReportType)}
            items={Object.entries(reportTypes).map(([id, name]) => ({ id, name }))}
          />
          {unavailable && <Text style={s.small}>This report does not include amounts due.</Text>}
          <Button
            disabled={unavailable}
            title="Print shift summary"
            onPress={() => issue('print')}
          />
          <View style={s.row}>
            <Button light disabled={unavailable} title="Share PDF" onPress={() => issue('pdf')} />
            <Button light title="Share full Excel report" onPress={() => issue('xlsx')} />
          </View>
        </View>
      )}
    </>
  );
}
const ownerPath = '/staff/owner-orders/';
function purpose(people: any[]) {
  return [
    { key: 'beneficiary', items: people },
    { key: 'purpose', options: ['Personal meal', 'Business hospitality'] },
    { key: 'occasion', optional: true },
    { key: 'guests', initial: '1' },
  ];
}
function details(v: any) {
  return {
    beneficiary: v.beneficiary,
    purpose: v.purpose,
    occasion: v.occasion || '',
    guests: Number(v.guests),
  };
}
export function OwnerRequest({ attempt, done }: { attempt: any; done: () => void }) {
  const { o, online, client } = useWork(),
    path = ownerPath + o.propertyId;
  const { data } = useFeed(online ? path + '?view=directory' : '');
  const returned = useFeed(online && data?.people?.length ? path + '?view=inbox' : '', 30000);
  const [replacement, replace] = useState('');
  const options = (returned.data?.entries ?? []).filter(
    (r: any) => r.outletId === o.id && r.own && r.state === 'correction' && !r.order,
  );
  const original = options.find((r: any) => r.id === replacement);
  const people = data?.people.filter((p: any) => p.id !== client.user.id);
  if (!people?.length) return null;
  const { payment: _payment, expectedTotalMinor, requestId, ...draft } = attempt.body;
  return (
    <>
      {!!options.length && (
        <Choice
          label="Replace returned request"
          value={replacement}
          set={replace}
          items={[
            { id: '', name: 'New request' },
            ...options.map((r: any) => ({
              id: r.id,
              name: r.beneficiary + ' · ' + money(r.amount) + ' · ' + r.id.slice(0, 8),
            })),
          ]}
        />
      )}
      <Action
        key={replacement}
        path={path}
        title="Executive order"
        disabled={!!replacement && !original}
        warning={
          'Request approval for ' + money(expectedTotalMinor) + '. No guest payment will be taken.'
        }
        fields={purpose(
          original ? people.filter((v: any) => v.id === original.beneficiaryId) : people,
        )}
        body={(v) => ({
          action: 'request',
          replaces: original?.id,
          id: requestId,
          ...details(v),
          expected: expectedTotalMinor,
          draft,
        })}
        after={() => {
          done();
          Alert.alert('Request submitted', 'Check Owner & director for the decision.');
        }}
      />
    </>
  );
}
function Owners() {
  const { o, client } = useWork(),
    path = ownerPath + o.propertyId,
    [input, enter] = useState(''),
    [number, find] = useState(''),
    [day, date] = useState(''),
    [last, through] = useState(''),
    [filter, search] = useState('');
  const { data: b, status } = useFeed(
    path +
      (day
        ? '?from=' + encodeURIComponent(day) + (last ? '&to=' + encodeURIComponent(last) : '')
        : '?view=inbox'),
    15000,
  );
  const bill = useFeed(number ? path + '/convertible?number=' + encodeURIComponent(number) : '');
  const rows =
    b?.entries.filter(
      (r: any) =>
        r.outletId === o.id &&
        [r.beneficiary, r.occasion, r.purpose, r.number, r.state, r.dailyNumber, r.reminder]
          .join(' ')
          .toLowerCase()
          .includes(filter.trim().toLowerCase()),
    ) ?? [];
  return (
    <>
      {status}
      <Field label="Statement date · blank for pending decisions" value={day} onChangeText={date} />
      {day ? <Field label="Through · YYYY-MM-DD" value={last} onChangeText={through} /> : null}
      <Field label="Search approvals" value={filter} onChangeText={search} />
      <Text style={s.h}>Needs attention · {rows.filter((r: any) => r.attention).length}</Text>
      {b?.canConvert && (
        <>
          <Field label="Unpaid order number" value={input} onChangeText={enter} />
          <Button title="Check conversion" onPress={() => find(input.trim())} />
          {bill.status}
          {bill.data && (
            <View style={s.card}>
              <Details data={bill.data} />
              <Action
                title="Convert order"
                fields={[
                  ...purpose(b.people.filter((p: any) => p.id !== client.user.id)),
                  'reason',
                ]}
                path={path}
                body={(v) => ({
                  action: 'convert',
                  id: v.requestId,
                  guestOrder: bill.data.id,
                  financialRevision: bill.data.financialRevision,
                  expected: bill.data.totalMinor,
                  reason: v.reason,
                  ...details(v),
                })}
                after={() => find('')}
              />
            </View>
          )}
        </>
      )}
      {!!rows.length && (
        <ReportSlip
          lines={[
            b.hotel,
            'Owner / Director',
            day || 'Pending',
            ...rows.map((r: any) =>
              [
                r.number || r.id.slice(0, 8),
                r.beneficiary,
                r.purpose,
                r.occasion,
                r.state,
                money(r.amount),
                ...(r.lines || []).map((l: any) => [l.qty || l.quantity, l.name].join(' ')),
              ].join(' '),
            ),
          ]}
        />
      )}
      {rows.map((r: any) => (
        <View key={r.id} style={s.card}>
          <Text style={s.h}>
            {r.number || 'Request'} · {money(r.amount)} · {pretty(r.state)}
          </Text>
          <Details
            data={{
              beneficiary: r.beneficiary,
              purpose: r.purpose,
              occasion: r.occasion,
              reminder: r.reminder,
              lines: r.lines,
              history: r.history,
            }}
          />
          {r.actions.map((decision: string) => (
            <Action
              key={decision}
              title={pretty(decision)}
              path={path}
              fields={[
                { key: 'reason', optional: decision === 'confirm' },
                ...(decision === 'personal'
                  ? [
                      {
                        key: 'method',
                        items: b.methods.map((id: string) => ({ id, name: paymentNames[id] })),
                      },
                    ]
                  : []),
                ...(decision === 'reassign' ? [{ key: 'beneficiary', items: r.reassignTo }] : []),
              ]}
              body={{ action: 'decide', decision, id: r.id, revision: r.revision }}
            />
          ))}
        </View>
      ))}
    </>
  );
}
