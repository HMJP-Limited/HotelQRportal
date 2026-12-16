import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { Action, Details } from './Action';
import { s, Tabs, Field, Button, useFeed, useWork, pretty, money } from './ui';
const today = () => new Date().toISOString().slice(0, 10);
export function Manager() {
  const { o, access, client } = useWork();
  const [tab, set] = useState('live'),
    [from, start] = useState(today),
    [to, end] = useState(today);
  const root = '/staff/property/' + o.propertyId + '/';
  const paths: Record<string, string> = {
    live: root + 'live',
    actions: root + 'manager-actions',
    schedule: root + 'shifts?from=' + from + '&to=' + to,
    performance: root + 'analytics?from=' + from + '&to=' + to + '&outletId=' + o.id,
    report: '/staff/outlet/' + o.id + '/shift-report?date=' + from,
  };
  const { data, status } = useFeed(paths[tab]!, 15000);
  const directory = useFeed(tab === 'schedule' ? root + 'staff-directory' : '');
  const staff = directory.data?.filter((r: any) =>
    r.roleAssignments.some((a: any) => !a.outletId || a.outletId === o.id),
  );
  return (
    <>
      <Tabs
        value={tab}
        set={set}
        items={{
          live: 'Live orders',
          actions: 'Approvals',
          schedule: 'Shifts',
          performance: 'Analytics',
          report: 'Shift report',
        }}
      />
      {!['live', 'actions'].includes(tab) && (
        <>
          <Field label="From · YYYY-MM-DD" value={from} onChangeText={start} />
          {tab !== 'report' && <Field label="To · YYYY-MM-DD" value={to} onChangeText={end} />}
        </>
      )}
      {status}
      {tab === 'live' &&
        data?.activeOrders
          .filter((r: any) => r.outletId === o.id)
          .map((r: any) => (
            <View key={r.id} style={s.card}>
              <Text style={s.h}>
                {r.number} · {money(r.totalMinor, r.currency)}
              </Text>
              <Text style={s.text}>
                {pretty(r.status)} · {pretty(r.sla)}
              </Text>
              {r.items.map((i: any) => (
                <Text key={i.id} style={s.text}>
                  {i.quantity} × {i.menuItemSnapshot.name}
                </Text>
              ))}
              <Action
                path={'/staff/orders/' + r.id + '/manager-action'}
                title="Request correction"
                fields={[
                  { key: 'action', options: ['refund', 'void', 'comp'] },
                  { key: 'amountMinor', optional: true },
                  'reason',
                ]}
              />
            </View>
          ))}
      {tab === 'actions' &&
        data
          ?.filter((r: any) => r.order.outletId === o.id)
          .map((r: any) => (
            <View key={r.id} style={s.card}>
              <Text style={s.h}>
                {r.order.number} · {pretty(r.action)}
              </Text>
              <Text style={s.text}>
                {r.reason} · {r.status} · {money(r.amountMinor, r.order.currency)}
              </Text>
              {access.has('property_admin') &&
                r.requestedBy !== client.user.id &&
                r.status === 'pending' &&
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
      {tab === 'schedule' && (
        <>
          {directory.status}
          <Action
            title="Schedule shift"
            path={root + 'shifts'}
            fields={[
              { key: 'userId', items: staff ?? [], label: 'Staff' },
              {
                key: 'role',
                options: ['waiter', 'kitchen', 'bar', 'runner', 'front_desk', 'manager'],
              },
              { key: 'startsAt', initial: from + 'T08:00:00.000Z' },
              { key: 'endsAt', initial: to + 'T16:00:00.000Z' },
            ]}
            body={{ outletId: o.id }}
          />
          {data
            ?.filter((r: any) => !r.outletId || r.outletId === o.id)
            .map((r: any) => (
              <View key={r.id} style={s.card}>
                <Text style={s.h}>{staff?.find((p: any) => p.id === r.userId)?.name}</Text>
                <Details data={r} />
                {r.outletId === o.id && (
                  <>
                    <Action
                      title="Reschedule"
                      path={'/staff/shifts/' + r.id}
                      method="PUT"
                      fields={[
                        { key: 'startsAt', initial: r.startsAt },
                        { key: 'endsAt', initial: r.endsAt },
                      ]}
                    />
                    <Action
                      title="Cancel shift"
                      path={'/staff/shifts/' + r.id}
                      method="DELETE"
                      danger
                    />
                  </>
                )}
              </View>
            ))}
        </>
      )}
      {['performance', 'report'].includes(tab) && data && (
        <View style={s.card}>
          <Details data={data} />
        </View>
      )}
      {data &&
        ((!data.length && Array.isArray(data)) ||
          (tab === 'live' && !data.activeOrders.some((r: any) => r.outletId === o.id))) && (
          <Text style={s.text}>No matching records</Text>
        )}
    </>
  );
}
export function Finance() {
  const { o, access } = useWork();
  const [tab, set] = useState('business-days'),
    [from, start] = useState(today),
    [to, end] = useState(today);
  const root = '/admin/finance/',
    base = root + tab,
    scope = { propertyId: o.propertyId, outletId: o.id },
    query = '?propertyId=' + o.propertyId + '&outletId=' + o.id;
  const range = ['report', 'expenses'].includes(tab);
  const { data, status } = useFeed(base + query + (range ? '&from=' + from + '&to=' + to : ''));
  const cats = useFeed(
    ['expenses', 'recurring-expenses'].includes(tab) ? root + 'expense-categories' + query : '',
  );
  const day = tab === 'business-days' && data?.find((r: any) => r.status === 'open');
  const admin = access.has('property_admin');
  const preview = useFeed(day ? base + '/' + day.id + '/close-preview' : '');
  const currency = { key: 'currency', initial: 'NGN' };
  return (
    <>
      <Tabs
        value={tab}
        set={set}
        items={{
          'business-days': 'Business days',
          expenses: 'Expenses',
          report: 'Summary',
          'expense-categories': 'Categories',
          suppliers: 'Suppliers',
          budgets: 'Budgets',
          'recurring-expenses': 'Recurring',
        }}
      />
      {range && (
        <>
          <Field label="From" value={from} onChangeText={start} />
          <Field label="To" value={to} onChangeText={end} />
        </>
      )}
      {status}
      {tab === 'business-days' &&
        data &&
        (day ? (
          <View style={s.card}>
            <Text style={s.h}>Open · {day.businessDate}</Text>
            <Action
              path={base + '/' + day.id + '/movements'}
              title="Cash movement"
              fields={[{ key: 'type', options: ['paid_in', 'paid_out'] }, 'amountMinor', 'reason']}
            />
            {preview.status}
            <Details data={preview.data} />
            <Action
              path={base + '/' + day.id + '/close'}
              title="Close business day"
              danger
              warning="Closing the day creates a permanent reconciliation."
              disabled={!preview.data}
              fields={['countedClosingCashMinor']}
            />
          </View>
        ) : (
          <Action
            title="Open business day"
            path={base + '/open'}
            body={scope}
            fields={[{ key: 'businessDate', initial: today() }, 'openingFloatMinor', currency]}
          />
        ))}
      {tab === 'expenses' && (
        <Action
          path={base}
          title="Create expense"
          fields={[
            { key: 'categoryId', items: cats.data ?? [] },
            { key: 'incurredOn', initial: today() },
            'amountMinor',
            currency,
            { key: 'paymentMethod', options: ['cash', 'bank', 'card', 'other'] },
            'remarks',
          ]}
          body={scope}
        />
      )}
      {admin && tab === 'budgets' && (
        <Action
          path={base}
          title="Create budget"
          body={scope}
          fields={[
            'name',
            { key: 'periodStart', initial: today() },
            'periodEnd',
            'amountMinor',
            currency,
          ]}
        />
      )}
      {admin && tab === 'recurring-expenses' && (
        <Action
          path={base}
          title="Schedule expense"
          body={scope}
          fields={[
            'name',
            { key: 'categoryId', items: cats.data ?? [] },
            'amountMinor',
            currency,
            { key: 'frequency', options: ['daily', 'weekly', 'monthly', 'yearly'] },
            { key: 'startsOn', initial: today() },
            'nextDueOn',
            { key: 'endsOn', optional: true },
          ]}
        />
      )}
      {admin && ['suppliers', 'expense-categories'].includes(tab) && (
        <Action
          path={base}
          title="Create record"
          fields={
            tab === 'suppliers' ? ['name', { key: 'email', optional: true }] : ['name', 'code']
          }
          body={{ propertyId: o.propertyId }}
        />
      )}
      {Array.isArray(data) ? (
        data.length ? (
          data
            .filter((r) => !r.outletId || r.outletId === o.id)
            .map((r) => (
              <View key={r.id} style={s.card}>
                <Details data={r} />
                {admin && tab === 'recurring-expenses' && r.outletId === o.id && (
                  <Action
                    method="PUT"
                    path={base + '/' + r.id}
                    title={r.isActive ? 'Pause recurring expense' : 'Resume recurring expense'}
                    body={{ isActive: !r.isActive }}
                  />
                )}
                {admin && tab === 'budgets' && r.outletId === o.id && (
                  <Action
                    method="PUT"
                    path={base + '/' + r.id}
                    title="Edit budget"
                    fields={[
                      { key: 'name', initial: r.name },
                      { key: 'amountMinor', initial: Number(r.amountMinor) / 100 },
                    ]}
                  />
                )}
                {tab === 'expenses' && r.status === 'draft' && (
                  <Action path={base + '/' + r.id + '/submit'} title="Submit" />
                )}
                {tab === 'expenses' && admin && r.status === 'submitted' && (
                  <Action
                    path={base + '/' + r.id + '/decision'}
                    title="Review expense"
                    fields={[{ key: 'decision', options: ['approve', 'reject'] }, 'reason']}
                  />
                )}
              </View>
            ))
        ) : (
          <Text style={s.text}>No records in this view</Text>
        )
      ) : (
        data && (
          <View style={s.card}>
            <Details data={data} />
          </View>
        )
      )}
    </>
  );
}
export function Reports() {
  const { client, o } = useWork();
  const [q, set] = useState(''),
    [cursor, page] = useState('');
  const { data, status } = useFeed(
    '/reports/my?limit=20&outletId=' +
      o.id +
      '&search=' +
      encodeURIComponent(q) +
      (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
    20000,
  );
  const inbox = useFeed('/reports/inbox');
  return (
    <>
      <Field
        label="Find a report"
        value={q}
        onChangeText={(v) => {
          page('');
          set(v);
        }}
      />
      {status}
      {data?.items.length === 0 && <Text style={s.text}>No shared reports for this outlet</Text>}
      {data?.items.map((r: any) => (
        <View key={r.id} style={s.card}>
          <Text style={s.h}>{r.title}</Text>
          <Text style={s.small}>
            {r.localFrom} – {r.localTo} · {r.status}
          </Text>
          {r.status === 'ready' && (
            <View style={s.row}>
              {r.formats.map((f: string) => (
                <Button
                  light
                  title={f.toUpperCase()}
                  key={f}
                  onPress={() =>
                    client.document('/reports/runs/' + r.id + '/download/' + f, true, f)
                  }
                />
              ))}
            </View>
          )}
        </View>
      ))}
      {data?.nextCursor && <Button title="Next" onPress={() => page(data.nextCursor)} />}
      {!!cursor && <Button light title="First page" onPress={() => page('')} />}
      {inbox.data?.recipients.map((r: any) => (
        <View key={r.id} style={s.card}>
          <Details data={r} />
          <Action
            title="Delivery preferences"
            method="PATCH"
            path={'/reports/recipients/' + r.id + '/preferences'}
            fields={['emailEnabled', 'inAppEnabled'].map((key) => ({
              key,
              options: ['yes', 'no'],
              initial: r[key] ? 'yes' : 'no',
            }))}
            body={({ emailEnabled, inAppEnabled }) => ({
              emailEnabled: emailEnabled === 'yes',
              inAppEnabled: inAppEnabled === 'yes',
            })}
          />
          <Action
            path={'/reports/recipients/' + r.id + '/verification'}
            title="Request verification code"
          />
          <Action
            path={'/reports/recipients/' + r.id + '/verify'}
            title="Verify"
            fields={['code']}
          />
        </View>
      ))}
    </>
  );
}
