import { Review29 } from './Review29';
import { localTime, shiftTime, addDays } from './localShift';
import { Text } from './locale';
import React, { useState } from 'react';
import { View } from 'react-native';
import { Directory } from './Overview';
import { cashDay, dateRange } from './safety';
import { type Input, Action, Details } from './Action';
import { Choice, Sheet, s, Tabs, Field, Button, useFeed, useWork, pretty, money, name } from './ui';
function propertyDate(zone?: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  return ['year', 'month', 'day'].map((k) => parts.find((p) => p.type === k)?.value).join('-');
}
function Summary({ data, currency }: { data: any; currency?: string }) {
  const [dimension, select] = useState(data.daily ? 'daily' : 'peakHours');
  const views: Record<string, string> = {
    daily: 'Daily',
    items: 'Products',
    outlets: 'Outlets',
    peakHours: 'Demand',
    paymentMethods: 'Payments',
  };
  const choices = Object.fromEntries(
    Object.entries(views).filter(([k]) => Array.isArray(data[k]) && data[k].length),
  );
  const rows = data[dimension] ?? [];
  const [expanded, expand] = useState(false);
  const metrics = [
    'netRevenueMinor',
    'revenueMinor',
    'grossProfitMinor',
    'operatingContributionMinor',
  ];
  const extra = Object.fromEntries(
    Object.entries(data).filter(
      ([k]) =>
        !metrics.includes(k) && k !== 'budgets' && k !== (data.daily ? 'daily' : 'peakHours'),
    ),
  );
  currency = currency ?? data.currency;

  const value = (r: any) => Number(r.revenueMinor ?? r.amountMinor ?? r.orderCount ?? 0);
  const [largest, sort] = useState(false);
  const peak = Math.max(1, ...rows.map(value));
  return (
    <View style={s.card}>
      {metrics.map(
        (k) =>
          data[k] != null && (
            <Text key={k} style={s.h}>
              {pretty(k.replace('Minor', ''))} · {money(data[k], currency)}
            </Text>
          ),
      )}
      {!!Object.keys(choices).length && (
        <Tabs
          items={choices}
          value={dimension}
          set={(v) => {
            select(v);
            sort(v === 'items' || v === 'outlets');
          }}
        />
      )}
      {rows.length > 1 && (
        <Button
          small
          light
          title={largest ? 'Original order' : 'Highest first'}
          onPress={() => sort(!largest)}
        />
      )}
      {(largest ? [...rows].sort((a, b) => value(b) - value(a)) : rows).map((r: any) => (
        <View key={r.date ?? r.hour ?? r.outletId ?? r.outletMenuItemId ?? r.method}>
          <Text style={s.small}>
            {r.name ?? r.date ?? r.hour ?? r.method} ·{' '}
            {(r.orderCount ?? r.orders) != null ? (r.orderCount ?? r.orders) + ' orders ' : ''}
            {r.quantity != null ? r.quantity + ' sold · ' : ''}
            {(r.revenueMinor ?? r.amountMinor) != null
              ? money(value(r), r.currency ?? currency)
              : ''}
          </Text>
          <View
            style={{
              marginTop: 4,
              height: 6,
              borderRadius: 6,
              backgroundColor: '#2d624f',
              width: `${Math.max(0, (value(r) / peak) * 100)}%`,
            }}
          />
        </View>
      ))}
      {data.budgets?.map((b: any) => (
        <Text key={b.id} style={[s.text, b.utilization >= 1 && { color: '#a33628' }]}>
          {b.name} · {Math.round(b.utilization * 100)}% used · {money(b.remainingMinor, currency)}{' '}
          left
        </Text>
      ))}
      {Object.keys(extra).length > 0 && (
        <>
          <Button
            light
            title={expanded ? 'Hide details' : 'View breakdown'}
            onPress={() => expand(!expanded)}
          />
          {expanded && <Details data={extra} currency={currency} />}
        </>
      )}
    </View>
  );
}
function shift(v: any) {
  const delta = Date.parse(v.endsAt) - Date.parse(v.startsAt);
  if (!Number.isFinite(delta) || delta < 900000 || delta > 86400000)
    throw Error('Use 15 minutes to 24 hours');
  return {
    ...v,
    startsAt: new Date(v.startsAt).toISOString(),
    endsAt: new Date(v.endsAt).toISOString(),
  };
}
const today = () => new Date().toISOString().slice(0, 10);
export function Manager() {
  const { o, access, client } = useWork();
  const meta = useFeed('/admin/finance/workspace').data?.properties.find(
    (p: any) => p.id === o.propertyId,
  );
  const [person, findPerson] = useState(''),
    [phase, setPhase] = useState('all');
  const [whole, all] = useState(false);
  const wide =
    access.task('manager.review') ||
    access.roles.some(
      (a) => !a.outletId && ['group_admin', 'property_admin', 'manager'].includes(a.role),
    );
  const [tab, set] = useState(wide ? 'live' : 'report'),
    [from, start] = useState(today),
    [to, end] = useState(today);
  React.useEffect(() => {
    if (meta) {
      start(propertyDate(meta.timeZone));
      end(propertyDate(meta.timeZone));
    }
  }, [meta?.timeZone]);
  const root = '/staff/property/' + o.propertyId + '/';
  const paths: Record<string, string> = {
    live: root + 'live',
    actions: root + 'manager-actions',
    schedule: root + 'shifts?from=' + from + '&to=' + to,
    performance:
      root + 'analytics?from=' + from + '&to=' + to + (whole && wide ? '' : '&outletId=' + o.id),
    report: '/staff/outlet/' + o.id + '/shift-report?date=' + from,
  };
  const valid = ['live', 'actions'].includes(tab) || dateRange(from, tab === 'report' ? from : to);
  const { data, status } = useFeed(valid ? paths[tab]! : '', 15000);
  const directory = useFeed(tab === 'schedule' ? root + 'staff-directory' : '');
  const zone = meta?.timeZone || client.hotelZone(o);
  const localShift = (v: any, except?: string) => {
    const start = shiftTime(v.startsAt, zone),
      end = shiftTime(v.endsAt, zone);
    if (
      data?.some(
        (x: any) =>
          x.id !== except &&
          x.userId === v.userId &&
          x.status !== 'cancelled' &&
          Date.parse(x.startsAt) < Date.parse(end) &&
          Date.parse(x.endsAt) > Date.parse(start),
      )
    )
      throw Error('This overlaps another shift. Check the schedule.');
    return shift({ ...v, startsAt: start, endsAt: end });
  };
  const [day, pickDay] = useState('');
  React.useEffect(() => pickDay(''), [from, to]);
  const staff = directory.data?.filter((r: any) =>
    r.roleAssignments.some((a: any) => !a.outletId || a.outletId === o.id),
  );
  return (
    <>
      <Tabs
        value={tab}
        set={set}
        items={
          !wide
            ? { report: 'Shift report' }
            : {
                live: 'Live orders',
                actions: 'Approvals',
                schedule: 'Shifts',
                performance: 'Analytics',
                report: 'Shift report',
              }
        }
      />
      {wide && tab === 'performance' && (
        <Tabs
          value={whole ? 'all' : 'one'}
          set={(v) => all(v === 'all')}
          items={{ one: name(o), all: 'All outlets' }}
        />
      )}
      {!['live', 'actions'].includes(tab) && (
        <>
          <Field label="From · YYYY-MM-DD" value={from} onChangeText={start} />
          {tab !== 'report' && <Field label="To · YYYY-MM-DD" value={to} onChangeText={end} />}
        </>
      )}
      {!valid && <Text style={s.text}>Enter a valid date range in YYYY-MM-DD format.</Text>}
      {status}
      {tab === 'live' && data && (
        <Directory
          data={data}
          render={(r) => (
            <Action
              path={'/staff/orders/' + r.id + '/manager-action'}
              title="Request correction"
              fields={[
                { key: 'action', options: ['refund', 'void', 'comp'] },
                { key: 'amountMinor', optional: true },
                'reason',
              ]}
            />
          )}
        />
      )}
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
          {valid && zone && (
            <View style={s.row}>
              <Button small light={!day} title="All dates" onPress={() => pickDay('')} />
              {Array.from(
                {
                  length: Math.min(
                    31,
                    1 + Math.round((Date.parse(to) - Date.parse(from)) / 86400000),
                  ),
                },
                (_, i) => addDays(from, i),
              ).map((d) => (
                <Button
                  small
                  key={d}
                  title={
                    d.slice(5) +
                    ' · ' +
                    (data ?? []).filter(
                      (v: any) =>
                        (!v.outletId || v.outletId === o.id) &&
                        localTime(v.startsAt, zone).startsWith(d),
                    ).length
                  }
                  light={day !== d}
                  onPress={() => pickDay(d)}
                />
              ))}
            </View>
          )}
          <Field label="Find staff" value={person} onChangeText={findPerson} />
          <Tabs
            value={phase}
            set={setPhase}
            items={{ all: 'All', scheduled: 'Scheduled', completed: 'Completed' }}
          />
          <Text style={s.small}>Hotel time · {zone || 'Waiting for hotel timezone'}</Text>
          <Action
            disabled={!zone}
            title="Schedule shift"
            path={root + 'shifts'}
            fields={[
              { key: 'userId', items: staff ?? [], label: 'Staff' },
              ...(wide
                ? [{ key: 'coverage', initial: 'outlet', options: ['outlet', 'property'] }]
                : []),
              {
                key: 'role',
                items: (v) =>
                  (staff?.find((r: any) => r.id === v.userId)?.roleAssignments ?? [])
                    .filter(
                      (a: any) =>
                        (!a.outletId || (v.coverage !== 'property' && a.outletId === o.id)) &&
                        ['waiter', 'kitchen', 'bar', 'runner', 'front_desk', 'manager'].includes(
                          a.role,
                        ),
                    )
                    .map((a: any) => ({ id: a.role, name: pretty(a.role) })),
              },
              { key: 'startsAt', localPicker: true, initial: from + ' 08:00' },
              { key: 'endsAt', localPicker: true, initial: from + ' 16:00' },
              ...['section', 'floor', 'notes'].map((key) => ({ key, optional: true })),
            ]}
            body={({ requestId: _id, ...v }) => {
              if (
                !staff
                  ?.find((r: any) => r.id === v.userId)
                  ?.roleAssignments.some(
                    (a: any) =>
                      a.role === v.role &&
                      (!a.outletId || (v.coverage !== 'property' && a.outletId === o.id)),
                  )
              )
                throw Error('Select an assigned role');
              const { coverage, ...rest } = v;
              return localShift({
                ...rest,
                outletId: wide && coverage === 'property' ? null : o.id,
              });
            }}
          />
          {data
            ?.filter(
              (r: any) =>
                (!r.outletId || r.outletId === o.id) &&
                (!day || !zone || localTime(r.startsAt, zone).startsWith(day)) &&
                (phase === 'all' || r.status === phase) &&
                [staff?.find((p: any) => p.id === r.userId)?.name, r.role, r.section, r.floor]
                  .join(' ')
                  .toLowerCase()
                  .includes(person.trim().toLowerCase()),
            )
            .map((r: any) => (
              <View key={r.id} style={s.card}>
                <Text style={s.h}>{staff?.find((p: any) => p.id === r.userId)?.name}</Text>
                <Details data={r} />
                <Text style={s.small}>
                  {r.outletId ? name(o) : 'Entire property'} ·{' '}
                  {new Date(r.startsAt).toLocaleString(undefined, { timeZone: meta?.timeZone })} –{' '}
                  {new Date(r.endsAt).toLocaleString(undefined, { timeZone: meta?.timeZone })}
                </Text>
                {(r.outletId === o.id || (!r.outletId && wide)) && (
                  <>
                    <Action
                      disabled={!zone}
                      title="Reschedule"
                      path={'/staff/shifts/' + r.id}
                      method="PUT"
                      fields={[
                        {
                          key: 'startsAt',
                          localPicker: true,
                          initial: zone ? localTime(r.startsAt, zone) : '',
                        },
                        {
                          key: 'endsAt',
                          localPicker: true,
                          initial: zone ? localTime(r.endsAt, zone) : '',
                        },
                        ...['section', 'floor', 'notes'].map((key) => ({
                          key,
                          optional: true,
                          initial: r[key],
                        })),
                        { key: 'status', options: ['scheduled', 'completed'], initial: r.status },
                      ]}
                      body={({ requestId: _id, ...v }) => {
                        const { userId: _user, ...rest } = localShift(
                          { ...v, userId: r.userId },
                          r.id,
                        );
                        return rest;
                      }}
                    />
                    {zone && r.status !== 'cancelled' && (
                      <Action
                        title="Copy to next week"
                        path={root + 'shifts'}
                        fields={['startsAt', 'endsAt'].map((key) => ({
                          key,
                          localPicker: true,
                          initial: addDays(localTime(r[key], zone), 7),
                        }))}
                        body={({ startsAt, endsAt }) =>
                          localShift({
                            startsAt,
                            endsAt,
                            userId: r.userId,
                            role: r.role,
                            outletId: r.outletId,
                            section: r.section ?? undefined,
                            floor: r.floor ?? undefined,
                            notes: r.notes ?? undefined,
                          })
                        }
                      />
                    )}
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
        <Summary data={data} currency={meta?.baseCurrency} />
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
  const { o, access, client } = useWork();
  const meta = useFeed('/admin/finance/workspace').data?.properties.find(
    (p: any) => p.id === o.propertyId,
  );
  const [state, statusFilter] = useState(''),
    [category, categoryFilter] = useState('');
  const [tab, set] = useState('business-days'),
    [from, start] = useState(today),
    [to, end] = useState(today);
  React.useEffect(() => {
    if (meta) {
      start(propertyDate(meta.timeZone));
      end(propertyDate(meta.timeZone));
    }
  }, [meta?.timeZone]);
  const [whole, all] = useState(false);
  const wide =
    access.task('finance.read', 'finance.expenses') ||
    access.roles.some(
      (r) =>
        !r.outletId && ['accountant', 'group_admin', 'property_admin', 'manager'].includes(r.role),
    );
  const allowWhole = wide && ['report', 'expenses', 'budgets', 'recurring-expenses'].includes(tab);
  const aggregate = allowWhole && whole;
  const root = '/admin/finance/',
    base = root + tab,
    scope = { propertyId: o.propertyId, outletId: o.id },
    query = '?propertyId=' + o.propertyId + (aggregate ? '' : '&outletId=' + o.id);
  const range = ['report', 'expenses'].includes(tab);
  const valid = !range || dateRange(from, to);
  const { data, status } = useFeed(
    valid
      ? base +
          query +
          (range ? '&from=' + from + '&to=' + to : '') +
          (tab === 'expenses'
            ? (state ? '&status=' + state : '') + (category ? '&categoryId=' + category : '')
            : '')
      : '',
  );
  const [comparison, compare] = useState(false);
  const duration = Date.parse(to) - Date.parse(from) + 86400000;
  const prior = valid && tab === 'report' && comparison && Number.isFinite(duration);
  const earlier = (day: string) => new Date(Date.parse(day) - duration).toISOString().slice(0, 10);
  const previous = useFeed(
    prior ? base + query + '&from=' + earlier(from) + '&to=' + earlier(to) : '',
  );
  const days = useFeed(
    tab === 'expenses' ? root + 'business-days' + query + '&status=open' : '',
    15000,
  );
  const suppliers = useFeed(
    ['expenses', 'recurring-expenses'].includes(tab) ? root + 'suppliers' + query : '',
  );
  const cats = useFeed(
    ['expenses', 'recurring-expenses', 'budgets'].includes(tab)
      ? root + 'expense-categories' + query
      : '',
  );
  const day = tab === 'business-days' && data?.find((r: any) => r.status === 'open');
  const admin = access.has('property_admin');
  const preview = useFeed(day ? base + '/' + day.id + '/close-preview' : '');
  const currency = { key: 'currency', initial: meta?.baseCurrency ?? 'NGN' };
  const now = propertyDate(meta?.timeZone);
  function editor(row?: any) {
    const expenses = tab === 'expenses',
      recurring = tab === 'recurring-expenses',
      budget = tab === 'budgets',
      supplier = tab === 'suppliers';
    const common: Input[] = [
      {
        key: 'categoryId',
        items: cats.data?.filter((x: any) => x.isActive) ?? [],
        optional: budget,
      },
      'amountMinor',
      currency,
    ];
    const vendor = {
      key: 'supplierId',
      items: suppliers.data?.filter((r: any) => r.status === 'active') ?? [],
      optional: true,
    };
    const specs: Input[] = expenses
      ? [
          ...common,
          vendor,
          { key: 'incurredOn', initial: now },
          { key: 'paymentMethod', options: ['cash', 'bank', 'card', 'room_charge', 'other'] },
          { key: 'reference', optional: true },
          'remarks',
        ]
      : recurring
        ? [
            'name',
            ...common,
            vendor,
            { key: 'frequency', options: ['daily', 'weekly', 'monthly', 'yearly'] },
            { key: 'interval', initial: 1 },
            { key: 'dayOfMonth', optional: true },
            { key: 'startsOn', initial: now },
            'nextDueOn',
            { key: 'endsOn', optional: true },
            { key: 'remarks', optional: true },
          ]
        : budget
          ? ['name', ...common, { key: 'periodStart', initial: now }, 'periodEnd']
          : supplier
            ? ['name', ...['contactName', 'email', 'phone'].map((key) => ({ key, optional: true }))]
            : ['name', 'code', { key: 'description', optional: true }];
    const propertyEntry = wide && !row && (expenses || recurring || budget);
    if (propertyEntry)
      specs.unshift({
        key: 'level',
        label: 'Scope',
        options: ['outlet', 'property'],
        initial: 'outlet',
      });
    const fields = specs.map((i) => {
      const f = typeof i === 'string' ? { key: i } : i,
        v = row?.[f.key];
      return v == null
        ? f
        : {
            ...f,
            initial:
              f.key === 'amountMinor'
                ? Number(v) / 100
                : /On$|^period/.test(f.key)
                  ? v.slice(0, 10)
                  : v,
          };
    });
    return (
      <Action
        title={
          row
            ? 'Edit details'
            : expenses
              ? 'Create expense'
              : recurring
                ? 'Schedule expense'
                : budget
                  ? 'Create budget'
                  : 'Create record'
        }
        fields={fields}
        path={base + (row ? '/' + row.id : '')}
        method={row ? 'PUT' : 'POST'}
        body={({ requestId: _id, ...v }) => {
          const shared = propertyEntry && v.level === 'property';
          delete v.level;
          if (shared && expenses && v.paymentMethod === 'cash')
            throw Error('Cash must use an outlet business day.');
          if (expenses)
            v.businessDayId =
              v.paymentMethod === 'cash'
                ? cashDay(days.data ?? [], o.propertyId, o.id, v.currency)
                : null;
          if (recurring) {
            v.interval = Number(v.interval);
            if (v.dayOfMonth) v.dayOfMonth = Number(v.dayOfMonth);
          }
          if (budget && !dateRange(v.periodStart, v.periodEnd)) throw Error('Check budget period');
          if (row)
            for (const f of fields)
              if (f.optional && v[f.key] === undefined && row[f.key] != null) v[f.key] = null;
          return {
            ...(row
              ? {}
              : expenses || recurring || budget
                ? shared
                  ? { propertyId: o.propertyId, outletId: null }
                  : scope
                : { propertyId: o.propertyId }),
            ...v,
          };
        }}
      />
    );
  }
  return (
    <>
      <Review29 key={o.id} finance />
      {allowWhole && tab !== 'report' && (
        <Tabs
          value={whole ? 'all' : 'one'}
          set={(v) => all(v === 'all')}
          items={{ one: 'Current outlet', all: 'Whole property' }}
        />
      )}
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
      {wide && tab === 'report' && (
        <Tabs
          value={aggregate ? 'all' : 'one'}
          set={(v) => all(v === 'all')}
          items={{ one: name(o), all: 'All outlets' }}
        />
      )}
      {aggregate && valid && <Comparison from={from} to={to} />}
      {range && (
        <>
          <Field label="From" value={from} onChangeText={start} />
          <Field label="To" value={to} onChangeText={end} />
        </>
      )}
      {status}
      {tab === 'report' && valid && (
        <Button
          light
          title={comparison ? 'Hide comparison' : 'Compare previous period'}
          onPress={() => compare(!comparison)}
        />
      )}
      {prior && previous.status}
      {prior && previous.data && data && data.currency === previous.data.currency && (
        <View style={s.card}>
          <Text style={s.h}>Previous period</Text>
          <Text style={s.small}>
            {earlier(from)} – {earlier(to)} · change to current
          </Text>
          {[
            'netRevenueMinor',
            'revenueMinor',
            'grossProfitMinor',
            'operatingContributionMinor',
            'expensesMinor',
          ]
            .filter((key) => data[key] != null && previous.data[key] != null)
            .map((key) => {
              const delta = Number(data[key]) - Number(previous.data[key]);
              return (
                <View style={s.row} key={key}>
                  <Text style={[s.small, s.fill]}>{pretty(key.replace('Minor', ''))}</Text>
                  <Text style={s.text}>
                    {money(previous.data[key], data.currency)} · {delta > 0 ? '+' : ''}
                    {money(delta, data.currency)}
                  </Text>
                </View>
              );
            })}
        </View>
      )}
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
            fields={[{ key: 'businessDate', initial: now }, 'openingFloatMinor', currency]}
          />
        ))}
      {!valid && <Text style={s.text}>Check the date range.</Text>}
      {tab === 'expenses' && (
        <>
          <Choice
            label="Status"
            value={state}
            items={['', 'draft', 'submitted', 'approved', 'rejected', 'voided'].map((id) => ({
              id,
              name: pretty(id) || 'All statuses',
            }))}
            set={statusFilter}
          />
          <Choice
            label="Category"
            value={category}
            items={[{ id: '', name: 'All categories' }, ...(cats.data ?? [])]}
            set={categoryFilter}
          />
          {days.status}
          {suppliers.status}
          <Text style={s.small}>
            {days.data?.length
              ? 'Cash expenses use the open day for this outlet.'
              : 'Open a business day to record cash expenses.'}
          </Text>
        </>
      )}
      {tab !== 'business-days' &&
        tab !== 'report' &&
        (tab === 'expenses' ||
          (admin && (!['suppliers', 'expense-categories'].includes(tab) || access.propertyWide))) &&
        editor()}
      {tab === 'recurring-expenses' && access.propertyWide && (
        <Action
          title="Generate due expenses"
          path={base + '/generate/' + now + '?propertyId=' + o.propertyId}
          warning={'Generate all scheduled expenses for this property through ' + now + '?'}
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
                {admin &&
                  ['budgets', 'recurring-expenses'].includes(tab) &&
                  r.outletId === o.id &&
                  editor(r)}
                {access.propertyWide && ['suppliers', 'expense-categories'].includes(tab) && (
                  <>
                    {editor(r)}
                    <Action
                      path={base + '/' + r.id}
                      method="PUT"
                      title={
                        (tab === 'suppliers' ? r.status === 'active' : r.isActive)
                          ? 'Deactivate'
                          : 'Activate'
                      }
                      body={
                        tab === 'suppliers'
                          ? { status: r.status === 'active' ? 'inactive' : 'active' }
                          : { isActive: !r.isActive }
                      }
                    />
                  </>
                )}
                {tab === 'expenses' && ['draft', 'rejected'].includes(r.status) && (
                  <>
                    {editor(r)}
                    <Action path={base + '/' + r.id + '/submit'} title="Submit" />
                  </>
                )}
                {tab === 'expenses' && admin && r.status === 'approved' && (
                  <Action
                    title="Void expense"
                    danger
                    fields={['reason']}
                    body={{ decision: 'void' }}
                    path={base + '/' + r.id + '/decision'}
                  />
                )}
                {tab === 'expenses' && admin && r.status === 'submitted' && (
                  <Action
                    path={base + '/' + r.id + '/decision'}
                    title="Review expense"
                    fields={[
                      {
                        key: 'decision',
                        options:
                          r.createdBy === client.user.id ? ['reject'] : ['approve', 'reject'],
                      },
                      'reason',
                    ]}
                  />
                )}
              </View>
            ))
        ) : (
          <Text style={s.text}>No records in this view</Text>
        )
      ) : (
        data && <Summary data={data} currency={data.currency} />
      )}
    </>
  );
}
function PreviewRows({ rows: source }: { rows: any[] }) {
  const [query, filter] = useState('');
  const rows = React.useMemo(
    () =>
      query.trim()
        ? source.filter((row) =>
            JSON.stringify(row).toLowerCase().includes(query.trim().toLowerCase()),
          )
        : source,
    [source, query],
  );
  const [index, change] = useState(0);
  const [sort, select] = useState('');
  const [desc, reverse] = useState(false);
  const keys = Object.keys(source[0] ?? {}).filter((k) =>
    ['string', 'number'].includes(typeof source[0][k]),
  );
  const sorted = sort
    ? [...rows].sort((a, b) => {
        const x = a[sort],
          y = b[sort];
        return (
          (desc ? -1 : 1) *
          (typeof x === 'number' && typeof y === 'number'
            ? x - y
            : String(x ?? '').localeCompare(String(y ?? '')))
        );
      })
    : rows;
  const start = Math.min(index, Math.max(0, Math.floor((rows.length - 1) / 30) * 30));
  return (
    <>
      {!!keys.length && (
        <View style={s.row}>
          {['', ...keys].map((k) => (
            <Button
              small
              light={sort !== k}
              key={k}
              title={k ? k + (sort === k ? (desc ? ' ↓' : ' ↑') : '') : 'Original order'}
              onPress={() => {
                reverse(k === sort && !desc);
                select(k);
                change(0);
              }}
            />
          ))}
        </View>
      )}
      <Field
        label="Search preview rows"
        value={query}
        onChangeText={(v) => {
          filter(v);
          change(0);
        }}
      />
      <Text style={s.small}>
        {rows.length} / {source.length} preview rows · Downloads include the full dataset
      </Text>
      {sorted.slice(start, start + 30).map((row: any, i: number) => (
        <Details key={start + i} data={row} />
      ))}
      {rows.length > 30 && (
        <View style={s.row}>
          <Button
            small
            light
            disabled={!start}
            title="Previous"
            onPress={() => change(start - 30)}
          />
          <Text style={s.small}>
            {start + 1}–{Math.min(rows.length, start + 30)} / {rows.length}
          </Text>
          <Button
            small
            light
            disabled={start + 30 >= rows.length}
            title="Next"
            onPress={() => change(start + 30)}
          />
        </View>
      )}
    </>
  );
}
export function Reports() {
  const { client, o } = useWork();
  const [site, selectSite] = useState(o.id);
  const [filters, setFilters] = useState<Record<string, string>>({}),
    [selected, pick] = useState(''),
    [view, nameView] = useState(''),
    [saved, save] = useState<Record<string, Record<string, string>>>(
      () => client.read(o, 'reportViews') ?? {},
    );
  const [q, set] = useState(''),
    [trail, setTrail] = useState<string[]>(['']);
  const cursor = trail[trail.length - 1]!;
  const page = (v: string) => {
    pick('');
    setTrail(v ? [...trail, v] : ['']);
  };
  const valid =
    (!filters.from || dateRange(filters.from, filters.to || filters.from)) &&
    (!filters.to || dateRange(filters.to, filters.to)) &&
    (!filters.currency || /^[A-Z]{3}$/.test(filters.currency));
  const options = {
    pack: ['management', 'operations', 'finance', 'payments', 'products', 'access', 'reliability'],
    frequency: ['on_demand', 'daily', 'weekly', 'monthly', 'quarterly', 'semiannual', 'annual'],
    status: ['ready', 'queued', 'running', 'failed', 'cancelled', 'expired'],
  };
  const change = (key: string, v: string) => {
    page('');
    setFilters({ ...filters, [key]: v });
  };
  const { data: preview, status: loading } = useFeed(selected ? '/reports/runs/' + selected : '');
  const { data, status } = useFeed(
    valid
      ? '/reports/my?limit=20' +
          (site ? '&outletId=' + site : '') +
          '&search=' +
          encodeURIComponent(q) +
          Object.entries(filters)
            .filter(([, v]) => !!v)
            .map(([k, v]) => '&' + k + '=' + encodeURIComponent(v))
            .join('') +
          (cursor ? '&cursor=' + encodeURIComponent(cursor) : '')
      : '',
    20000,
  );
  const inbox = useFeed('/reports/inbox');
  return (
    <>
      <Choice
        label="Report scope"
        value={site}
        items={[
          { id: '', name: 'All permitted outlets' },
          ...client.outlets
            .filter((x) => x.propertyId === o.propertyId)
            .map((x) => ({ id: x.id, name: name(x) })),
        ]}
        set={(v) => {
          page('');
          pick('');
          selectSite(v);
        }}
      />
      <Field
        label="Find a report"
        value={q}
        onChangeText={(v) => {
          page('');
          set(v);
        }}
      />
      <View style={s.card}>
        {Object.entries(options).map(([key, values]) => (
          <Choice
            key={key}
            label={pretty(key)}
            items={['', ...values].map((id) => ({ id, name: pretty(id) || 'All' }))}
            value={filters[key] ?? ''}
            set={(v) => change(key, v)}
          />
        ))}
        {['from', 'to', 'currency'].map((key) => (
          <Field
            key={key}
            label={pretty(key)}
            placeholder={key === 'currency' ? 'NGN' : 'YYYY-MM-DD'}
            value={filters[key] ?? ''}
            onChangeText={(v) => change(key, v.toUpperCase())}
          />
        ))}
        {!valid && <Text style={s.text}>Check the date range and three-letter currency.</Text>}
        <Field label="Save this view" value={view} onChangeText={nameView} maxLength={60} />
        <View style={s.row}>
          <Button
            small
            title="Save"
            disabled={!view.trim() || !valid}
            onPress={() => {
              const next = { ...saved, [view.trim()]: { ...filters, search: q, site } };
              client.save(o, 'reportViews', next);
              save(next);
              nameView('');
            }}
          />
          <Button
            small
            light
            title="Clear filters"
            onPress={() => {
              page('');
              set('');
              setFilters({});
            }}
          />
        </View>
        {Object.entries(saved).map(([name, { search, site: scope, ...f }]) => (
          <View key={name} style={s.row}>
            <Button
              light
              title={name}
              onPress={() => {
                page('');
                if (
                  scope &&
                  !client.outlets.some((x) => x.id === scope && x.propertyId === o.propertyId)
                )
                  throw Error('Outlet no longer available.');
                selectSite(scope ?? o.id);
                set(search ?? '');
                setFilters(f);
              }}
            />
            <Button
              small
              light
              danger
              title="Remove"
              onPress={() => {
                const next = { ...saved };
                delete next[name];
                client.save(o, 'reportViews', next);
                save(next);
              }}
            />
          </View>
        ))}
      </View>
      {!!selected && (
        <Sheet title="Report preview" close={() => pick('')}>
          {loading}
          {preview && (
            <>
              <Text style={s.h}>{preview.title}</Text>
              <Details data={preview.warnings} />
              <Details data={preview.preview?.summary} />
              {preview.preview?.tables.map((table: any) => (
                <View style={s.card} key={table.id}>
                  <Text style={s.h}>{table.title}</Text>
                  <Text style={s.small}>{table.note}</Text>
                  {preview.formats.includes('csv') && (
                    <Button
                      title="Share dataset CSV"
                      onPress={() =>
                        client.document(
                          '/reports/runs/' +
                            selected +
                            '/download/csv?dataset=' +
                            encodeURIComponent(table.id),
                          true,
                          'csv',
                        )
                      }
                    />
                  )}
                  <PreviewRows key={selected + table.id} rows={table.rows} />
                </View>
              ))}
            </>
          )}
        </Sheet>
      )}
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
              <Button title="Preview" onPress={() => pick(r.id)} />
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
      {!!cursor && <Button light title="Previous" onPress={() => setTrail(trail.slice(0, -1))} />}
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

function Comparison({ from, to }: { from: string; to: string }) {
  const { o, client } = useWork();
  const [rows, set] = useState<{ id: string; name: string; value?: number; currency?: string }[]>(
    [],
  );
  const [rank, sort] = useState(false);
  const [metric, choose] = useState('revenueMinor');
  const list = client.outlets.filter((x) => x.propertyId === o.propertyId);
  const signature = list.map((x) => x.id).join(',');
  React.useEffect(() => {
    let active = true;
    set([]);
    async function load() {
      for (const outlet of list) {
        if (!active || client.closed) return;
        const r = await client
          .api(
            '/admin/finance/report?propertyId=' +
              o.propertyId +
              '&outletId=' +
              outlet.id +
              '&from=' +
              from +
              '&to=' +
              to,
          )
          .catch(() => undefined);
        if (active)
          set((prev) => [
            ...prev,
            {
              id: outlet.id,
              name: name(outlet),
              value: r?.[metric] != null ? Number(r[metric]) : undefined,
              currency: r?.currency,
            },
          ]);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [signature, client, from, to, metric]);
  return (
    <View style={s.card}>
      <Text style={s.h}>Compare outlets</Text>
      <Tabs
        items={{
          revenueMinor: 'Revenue',
          operatingExpenseMinor: 'Expenses',
          grossProfitMinor: 'Gross profit',
        }}
        value={metric}
        set={choose}
      />
      <Button
        small
        light={!rank}
        title={rank ? 'Restore outlet order' : 'Rank within currency'}
        onPress={() => sort(!rank)}
      />
      <Text style={s.small}>
        {rows.filter((r) => r.value != null).length} of {list.length} outlets reporting
      </Text>
      {Array.from(
        new Set(rows.filter((r) => r.value != null && r.currency).map((r) => r.currency!)),
      ).map((currency) => {
        const amounts = rows
          .filter((r) => r.currency === currency && r.value != null)
          .map((r) => r.value!);
        return (
          <View key={currency} style={s.card}>
            <Text style={s.cap}>
              {currency} · {amounts.length} outlets
            </Text>
            <Text style={s.h}>
              {money(
                amounts.reduce((a, b) => a + b, 0),
                currency,
              )}
            </Text>
            <Text style={s.small}>
              {money(Math.min(...amounts), currency)} – {money(Math.max(...amounts), currency)}
            </Text>
          </View>
        );
      })}
      {(rank
        ? [...rows].sort(
            (a, b) =>
              (a.currency ?? '~').localeCompare(b.currency ?? '~') ||
              (b.value ?? -Infinity) - (a.value ?? -Infinity),
          )
        : rows
      ).map((r) => {
        const max = Math.max(
          1,
          ...rows.filter((v) => v.currency === r.currency).map((v) => Math.abs(v.value ?? 0)),
        );
        return (
          <View key={r.id}>
            <Text style={s.text}>
              {r.name} · {r.value == null ? '—' : money(r.value, r.currency)}
            </Text>
            {r.value != null && (
              <View
                style={{
                  marginTop: 5,
                  height: 7,
                  borderRadius: 6,
                  backgroundColor: r.value < 0 ? '#ab422c' : '#388665',
                  width: ((Math.abs(r.value) * 100) / max + '%') as `${number}%`,
                }}
              />
            )}
          </View>
        );
      })}
    </View>
  );
}
