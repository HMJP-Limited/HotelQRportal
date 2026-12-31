import { useCheckout, type CheckoutProps } from '../../staff/src/lib/use-checkout';
import { useFolio, type FolioProps } from '../../staff/src/lib/use-folio';
import { useResidence, type ResidenceProps } from '../../staff/src/lib/use-residence';
import { useStayDocuments, type IssueProps } from '../../staff/src/lib/use-stay-documents';
import { systemPrint } from './systemPrint';
import { printToFileAsync } from 'expo-print';
import { useAdmission, type AdmissionProps } from '../../staff/src/lib/use-admission';
import { useGuestRegister, type RegisterProps } from '../../staff/src/lib/use-guest-register';
import * as Picker from 'expo-image-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Image } from 'react-native';
import * as vault from 'expo-secure-store';
import { useDeskContinuity, type Outbox } from '../../staff/src/lib/use-desk-continuity';
import { BookingPreview } from './BookingPreview';
import { randomUUID, digestStringAsync, CryptoDigestAlgorithm } from 'expo-crypto';
import {
  holdClock,
  roomLabel,
  eventLabel,
  shiftDay,
  quoteTarget,
  type QuoteTarget,
} from '../../../packages/contracts/src/reception';
import React, { useState, useEffect } from 'react';
import { View, AppState } from 'react-native';
import { Text } from './locale';
import { Button, Field, Choice, s, useWork } from './ui';
import {
  deskPath,
  deskFilters,
  visibleQueues,
  deskOperation,
  queueLine,
  detailLines,
  dateLabel,
  type QueueQuery,
  type DeskQueue,
  deskDate,
  deskSections,
  type ReceptionDesk,
  type DeskSection,
} from '../../../packages/contracts/src/reception';

const box: Outbox = {
  async station() {
    const id = vault.getItem('desk.station') || randomUUID();
    vault.setItem('desk.station', id);
    return { proof: id, station: await digestStringAsync(CryptoDigestAlgorithm.SHA256, id) };
  },
  async read(k) {
    return vault.getItem(k);
  },
  async put(k, text) {
    if (vault.getItem(k)) throw Error('Protected record pending');
    vault.setItem(k, text);
  },
  async remove(k, id) {
    const old = vault.getItem(k);
    if (old && JSON.parse(old).id === id) await vault.deleteItemAsync(k);
  },
};
// Reception data stays in memory only. The general mobile feed can persist offline copies.
export function ReceptionDeskScreen({
  controls,
}: {
  controls: (action: ReturnType<typeof deskOperation>) => void;
}) {
  const { o, online, client } = useWork();
  const [tab, open] = useState<DeskSection>('Today'),
    [selected, pick] = useState(''),
    [term, edit] = useState(''),
    [search, find] = useState('');
  const selecting = React.useRef(false);
  const [now, tick] = useState(Date.now),
    [refresh, bump] = useState(0),
    [active, focus] = useState(AppState.currentState === 'active');
  const [result, set] = useState<{ key: string; data: ReceptionDesk; updated: number }>(),
    [error, fail] = useState(false);
  const [work, filter] = useState<QueueQuery>({}),
    [date, enterDate] = useState('');
  const [first, move] = useState('');
  const [quote, launch] = useState<{ walk: boolean; target?: QuoteTarget }>();
  const path = deskPath(o.propertyId, tab, selected, work, first),
    key = JSON.stringify([path, search, refresh]);
  useEffect(() => {
    const clock = setInterval(() => tick(Date.now()), 1000);
    const sub = AppState.addEventListener('change', (state) => {
      if (selecting.current) return;
      focus(state === 'active');
      set(undefined);
    });
    return () => {
      sub.remove();
      clearInterval(clock);
    };
  }, []);
  useEffect(() => {
    let live = true,
      busy = false;
    set(undefined);
    fail(false);
    if (!online || !active) return;
    const load = async () => {
      if (busy) return;
      busy = true;
      try {
        const data: ReceptionDesk = await client.api(
          path,
          undefined,
          'GET',
          false,
          undefined,
          search,
        );
        if (live) {
          set({ key, data, updated: Date.now() });
          fail(false);
        }
      } catch {
        if (live) {
          set(undefined);
          fail(true);
        }
      } finally {
        busy = false;
      }
    };
    void load();
    const timer = setInterval(load, 15000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [online, active, client, key, path, search]);
  const retry = <Button light title="Refresh" onPress={() => bump((v) => v + 1)} />;
  const items = useDeskContinuity({
    property: o.propertyId,
    user: client.user.id,
    active: active && !error,
    online,
    today: result?.data.today,
    booking: result?.data.selected,
    box,
    uuid: randomUUID,
    send: (path, body) => client.api(path, body, 'POST'),
    refresh: () => bump((v) => v + 1),
  });
  const continuity = items.map((c, i) =>
    c.run ? (
      <Button key={i} light title={c.label} onPress={c.run} />
    ) : c.set ? (
      <Field
        key={i}
        label={c.label}
        value={c.value}
        secureTextEntry={c.private}
        onChangeText={c.set}
      />
    ) : (
      <Text key={i}>{c.label}</Text>
    ),
  );
  if (!active) return <Text>Reception records hidden until active.</Text>;
  if (!online)
    return (
      <View style={s.card}>
        <Text>Offline · Live records hidden.</Text>
        {continuity}
      </View>
    );
  if (
    !result ||
    result.key !== key ||
    result.data.operatorId !== client.user.id ||
    result.data.property !== o.propertyId ||
    now - result.updated > 35000
  )
    return (
      <>
        <Text>{error ? 'Cannot verify reception access.' : 'Checking reception access…'}</Text>
        {error && (
          <Button
            light
            title="Return to diary"
            onPress={() => {
              filter({});
              enterDate('');
              pick('');
              open('Today');
              edit('');
              find('');
              bump((v) => v + 1);
            }}
          />
        )}
        {retry}
      </>
    );
  const data = result.data,
    b = data.selected,
    list = data.work,
    clock = Date.parse(data.now) + Math.max(0, now - result.updated);
  return (
    <>
      <View style={s.card}>
        {data.paymentAlerts?.map((notice, i) => (
          <Text accessibilityLiveRegion="polite" key={i}>
            {notice}
          </Text>
        ))}
        <Text style={s.cap}>
          {data.properties.find((p) => p.id === o.propertyId)?.name} · {data.operator}
        </Text>
        <Text>
          {data.today} · {deskDate(clock, true)} WAT
        </Text>
        <Text>
          {data.shift && Date.parse(data.shift.endsAt) > clock
            ? data.shift.role +
              ' · ' +
              deskDate(data.shift.startsAt) +
              ' – ' +
              deskDate(data.shift.endsAt)
            : 'No current hotel shift'}
        </Text>
        <Text>Online · Updated {deskDate(data.now, true)}</Text>
        {retry}
      </View>
      {data.layout && data.manage && continuity}
      {data.layout && online && b?.state === 'Departed' && (
        <Checkout
          key={'Checkout:' + client.user.id + o.propertyId + b.id}
          booking={b.id}
          reference={b.reference}
          send={(body) =>
            client.api('/staff/reception/checkout-documents/' + o.propertyId, body, 'POST')
          }
          save={async (pdf) => {
            const file = new File(Paths.cache, randomUUID() + '.pdf');
            try {
              file.create();
              file.write(pdf, { encoding: 'base64' });
              await systemPrint(file.uri);
              return 'Issue recorded. Confirm printer output.';
            } finally {
              if (file.exists) file.delete();
            }
          }}
        />
      )}
      {data.layout && online && b && ['In house', 'Confirmed'].includes(b.state) && (
        <GuestFolio
          key={'GuestFolio:' + client.user.id + o.propertyId + b.id}
          booking={b.id}
          reference={b.reference}
          uuid={randomUUID}
          send={(body) => client.api('/staff/reception/folio/' + o.propertyId, body, 'POST')}
        />
      )}
      {data.layout && data.manage && b?.state === 'In house' && (
        <Residence
          key={'Residence:' + client.user.id + o.propertyId + b.id}
          booking={b.id}
          reference={b.reference}
          refresh={() => bump((v) => v + 1)}
          uuid={randomUUID}
          send={(body) => client.api('/staff/reception/residence/' + o.propertyId, body, 'POST')}
        />
      )}
      {data.layout && data.manage && b?.state === 'In house' && (
        <StayDocuments
          key={'StayDocuments:' + client.user.id + o.propertyId + b.id}
          booking={b.id}
          reference={b.reference}
          uuid={randomUUID}
          send={(body) =>
            client.api('/staff/reception/stay-documents/' + o.propertyId, body, 'POST')
          }
        />
      )}
      {data.layout && data.manage && b && ['Held', 'Confirmed'].includes(b.state) && (
        <Admission
          key={'Admission:' + client.user.id + o.propertyId + b.id + b.state}
          reference={b.reference}
          booking={b.id}
          today={data.today}
          uuid={randomUUID}
          refresh={() => bump((v) => v + 1)}
          send={(body) => client.api('/staff/reception/admission/' + o.propertyId, body, 'POST')}
        />
      )}
      {data.layout && data.manage && b && (
        <GuestRegister
          key={'GuestRegister:' + client.user.id + o.propertyId + b.id}
          selecting={selecting}
          booking={b.id}
          send={(body) => client.api('/staff/reception/register/' + o.propertyId, body, 'POST')}
        />
      )}
      {data.layout && data.manage && quote ? (
        <BookingPreview
          {...quote}
          property={o.propertyId}
          today={data.today}
          uuid={randomUUID}
          get={(path) => client.api(path)}
          save={(path, body) => client.api(path, body, 'POST')}
          close={() => launch(undefined)}
          done={(id) => {
            launch(undefined);
            open('Today');
            edit('');
            find('');
            filter({});
            pick(id);
            bump((v) => v + 1);
          }}
        />
      ) : !data.layout ? (
        <Text>Management must first select the reception layout in QR Admin.</Text>
      ) : (
        <>
          <View style={s.row}>
            {data.manage && (
              <>
                <Button title="Enquiry and quote" onPress={() => launch({ walk: false })} />
                <Button light title="Walk-in today" onPress={() => launch({ walk: true })} />
              </>
            )}
            {deskSections
              .filter((t) => t !== 'Guests' || data.guestAccess)
              .map((t) => (
                <Button
                  small
                  key={t}
                  title={t}
                  light={tab !== t}
                  onPress={() => {
                    filter({});
                    enterDate('');
                    open(t);
                    find('');
                    edit('');
                  }}
                />
              ))}
          </View>
          <Field
            label={
              data.guestAccess
                ? 'Booking, room or last 3 guest reference characters'
                : 'Booking or room'
            }
            maxLength={160}
            value={term}
            onChangeText={edit}
          />
          <Button
            title="Search"
            onPress={() => {
              filter({});
              enterDate('');
              find(term.trim());
            }}
          />
          {tab === 'Today' && (
            <Choice
              label="Work queue"
              items={[
                { id: '', name: 'Today’s diary' },
                ...visibleQueues(data.manage).map((id) => ({ id, name: id })),
              ]}
              value={work.queue || ''}
              set={(q) => {
                edit('');
                find('');
                enterDate('');
                filter(q ? { queue: q as DeskQueue } : {});
              }}
            />
          )}
          {list && (
            <>
              {deskFilters.map((k) =>
                k === 'date' ? null : list.choices[k].length || work[k] ? (
                  <Choice
                    key={k}
                    label={k === 'clerk' ? 'Assigned clerk' : k}
                    items={[
                      { id: '', name: 'All' },
                      ...list.choices[k].map((o) => ({ id: o.value, name: o.label })),
                    ]}
                    value={work[k] || ''}
                    set={(value) => filter({ ...work, [k]: value, page: 0 })}
                  />
                ) : null,
              )}
              <Field
                label={dateLabel(work.queue) + ' · YYYY-MM-DD'}
                value={date}
                onChangeText={enterDate}
                maxLength={10}
              />
              <View style={s.row}>
                <Button
                  light
                  title="Apply date"
                  disabled={
                    !!date &&
                    (!/^\d{4}-\d\d-\d\d$/.test(date) ||
                      !Number.isFinite(Date.parse(date)) ||
                      new Date(date).toISOString().slice(0, 10) !== date)
                  }
                  onPress={() => filter({ ...work, date, page: 0 })}
                />
                <Button
                  light
                  title="Reset filters"
                  onPress={() => {
                    enterDate('');
                    filter({ queue: work.queue });
                  }}
                />
              </View>
            </>
          )}
          {b && (
            <View style={s.card}>
              <Text style={s.cap}>
                Selected · {b.reference} · Room {b.number}
              </Text>
              <Text>
                {b.arrival} → {b.departure} · {b.state} {b.guest}
              </Text>
              {b.detail?.expires && <Text>{holdClock(b.detail.expires, clock)}</Text>}
              {data.manage && quoteTarget(b) && (
                <Button
                  title="Preview room or date change"
                  onPress={() => launch({ walk: false, target: quoteTarget(b) })}
                />
              )}
              {b.detail &&
                detailLines(b.detail).map((line, i) => (
                  <Text key={i}>
                    {i === 0 ? 'Next · ' : ''}
                    {line}
                  </Text>
                ))}
              <Button light title="Clear selection" onPress={() => pick('')} />
            </View>
          )}
          {data.manage && (
            <Button title="Hotel controls" onPress={() => controls(deskOperation(b))} />
          )}
          {data.board && (
            <>
              {tab === 'Calendar' && (
                <>
                  <Text>
                    {data.board.start} → {data.board.end} · WAT · End exclusive
                  </Text>
                  <View style={s.row}>
                    <Button
                      title="Previous"
                      onPress={() => move(shiftDay(data.board!.start, -data.board!.days))}
                    />
                    <Button title="Today" onPress={() => move('')} />
                    <Button title="Next" onPress={() => move(data.board!.end)} />
                  </View>
                </>
              )}
              {data.board.rooms.map((r) => (
                <View key={r.id} style={s.card}>
                  <Text style={s.cap}>{roomLabel(r)}</Text>
                  {tab === 'Rooms' && r.next?.booking && (
                    <Button
                      title={'Open ' + r.next.reference}
                      onPress={() => pick(r.next!.booking!)}
                    />
                  )}
                  {r.events.map((e, i) =>
                    e.booking ? (
                      <Button
                        light
                        title={
                          eventLabel(e) + (e.expires ? ' · ' + holdClock(e.expires, clock) : '')
                        }
                        key={i}
                        onPress={() => pick(e.booking!)}
                      />
                    ) : (
                      <Text key={i}>{eventLabel(e)}</Text>
                    ),
                  )}
                </View>
              ))}
            </>
          )}
          {!data.board && data.more && <Text>First 50 matches. Narrow your search.</Text>}
          {list && (
            <>
              <Text style={s.cap}>
                {work.queue} · {list.total} · Overdue first
              </Text>
              {list.rows.map((r) =>
                r.booking ? (
                  <Button
                    key={r.id}
                    light={r.booking !== selected}
                    title={r.title + ' · ' + queueLine(r)}
                    onPress={() => pick(r.booking!)}
                  />
                ) : (
                  <View key={r.id} style={s.card}>
                    <Text style={s.cap}>{r.title}</Text>
                    <Text>{queueLine(r)}</Text>
                  </View>
                ),
              )}
              {list.total > 50 && (
                <View style={s.row}>
                  <Button
                    title="Previous"
                    disabled={!list.page}
                    onPress={() => filter({ ...work, page: list.page - 1 })}
                  />
                  <Text>Page {list.page + 1}</Text>
                  <Button
                    title="Next"
                    disabled={(list.page + 1) * 50 >= list.total}
                    onPress={() => filter({ ...work, page: list.page + 1 })}
                  />
                </View>
              )}
            </>
          )}
          {!data.board && !list && !data.bookings.length && (search || tab !== 'Shift') && (
            <Text>No matching reservations.</Text>
          )}
          {!data.board &&
            data.bookings.map((r) => (
              <Button
                light={r.id !== selected}
                key={r.id}
                title={[
                  r.reference,
                  'Room ' + r.number,
                  r.arrival + ' → ' + r.departure,
                  r.state,
                  r.guest,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                onPress={() => pick(r.id)}
              />
            ))}
        </>
      )}
    </>
  );
}
function GuestRegister({
  selecting,
  ...props
}: Omit<RegisterProps, 'deliver'> & { selecting: { current: boolean } }) {
  const [error, say] = useState('');
  const controls = useGuestRegister({
    ...props,
    deliver: async (name, content, mime) => {
      const file = new File(Paths.cache, randomUUID() + '-' + name);
      try {
        if (mime === 'application/json') file.write(content);
        else file.write(content, { encoding: 'base64' });
        await Sharing.shareAsync(file.uri, { mimeType: mime });
      } finally {
        if (file.exists) file.delete();
      }
    },
  });
  return (
    <View style={s.card}>
      {controls.map((c, i) =>
        c.run ? (
          <Button key={i} light title={c.label} onPress={c.run} />
        ) : c.set ? (
          <Field key={i} label={c.label} value={c.value} autoCorrect={false} onChangeText={c.set} />
        ) : c.src?.startsWith('data:image') ? (
          <Image
            key={i}
            style={{ height: 480, width: '100%' }}
            resizeMode="contain"
            source={{ uri: c.src }}
          />
        ) : c.upload ? (
          <Button
            key={i}
            light
            title={'Select scans · ' + c.label}
            onPress={async () => {
              selecting.current = true;
              say('');
              try {
                const r = await Picker.launchImageLibraryAsync({
                  allowsMultipleSelection: true,
                  selectionLimit: 8,
                  base64: true,
                });
                if (!r.canceled) {
                  if (
                    r.assets.some((a) => !a.base64) ||
                    r.assets.reduce((n, a) => n + (a.base64?.length || 0), 0) > 5600000
                  )
                    throw Error();
                  c.upload?.(r.assets.map((a) => a.base64!));
                }
              } catch {
                say('Choose JPEG or PNG scans totalling up to 4 MiB.');
              } finally {
                selecting.current = false;
              }
            }}
          />
        ) : (
          <Text key={i}>
            {c.src ? 'Inspect PDF originals on the protected web desk.' : c.label}
          </Text>
        ),
      )}
      {error ? <Text>{error}</Text> : null}
    </View>
  );
}
function Admission(props: AdmissionProps) {
  const controls = useAdmission(props);
  return (
    <View style={s.card}>
      {controls.map((c, i) =>
        c.run ? (
          <Button key={i} light title={c.label} onPress={c.run} />
        ) : c.set ? (
          <Field key={i} label={c.label} value={c.value} autoCorrect={false} onChangeText={c.set} />
        ) : (
          <Text key={i}>{c.label}</Text>
        ),
      )}
    </View>
  );
}
function StayDocuments(props: Omit<IssueProps, 'print'>) {
  const controls = useStayDocuments({
    ...props,
    print: async (lines) => {
      const html =
        '<html><head><meta charset="utf-8"></head><body style="padding:24px;font:16px/1.5 sans-serif;overflow-wrap:anywhere">' +
        lines
          .map((line, i) => {
            const tag = i === 1 ? 'h1' : i === 2 ? 'h2' : 'p';
            return (
              '<' +
              tag +
              '>' +
              line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') +
              '</' +
              tag +
              '>'
            );
          })
          .join('') +
        '</body></html>';
      const file = new File((await printToFileAsync({ html, width: 595, height: 842 })).uri);
      try {
        await systemPrint(file.uri);
      } finally {
        if (file.exists) file.delete();
      }
    },
  });
  return (
    <View style={s.card}>
      {controls.map((c, i) =>
        c.run ? (
          <Button key={i} light title={c.label} onPress={c.run} />
        ) : c.set ? (
          <Field key={i} label={c.label} value={c.value} onChangeText={c.set} />
        ) : (
          <Text key={i}>{c.label}</Text>
        ),
      )}
    </View>
  );
}

function Residence(props: ResidenceProps) {
  const controls = useResidence(props);
  return (
    <View style={s.card}>
      {controls.map((c, i) =>
        c.run ? (
          <Button key={i} light title={c.label} onPress={c.run} />
        ) : c.set ? (
          <Field key={i} label={c.label} value={c.value} onChangeText={c.set} />
        ) : (
          <Text key={i}>{c.label}</Text>
        ),
      )}
    </View>
  );
}

function GuestFolio(props: FolioProps) {
  const controls = useFolio(props);
  return (
    <View style={s.card}>
      {controls.map((c, i) =>
        c.run ? (
          <Button key={i} light title={c.label} onPress={c.run} />
        ) : c.set ? (
          <Field key={i} label={c.label} value={c.value} onChangeText={c.set} />
        ) : (
          <Text key={i}>{c.label}</Text>
        ),
      )}
    </View>
  );
}

function Checkout(props: CheckoutProps) {
  const { buttons, busy, message } = useCheckout(props);
  return (
    <View style={s.card}>
      {!busy && buttons.map((b) => <Button key={b.label} light title={b.label} onPress={b.run} />)}
      <Text>{busy ? 'Preparing documents…' : message}</Text>
    </View>
  );
}
