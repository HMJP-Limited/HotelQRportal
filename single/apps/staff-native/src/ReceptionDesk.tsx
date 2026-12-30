import React, { useState, useEffect } from 'react';
import { View, AppState } from 'react-native';
import { Text } from './locale';
import { Button, Field, s, useWork } from './ui';
import {
  deskPath,
  deskDate,
  deskSections,
  type ReceptionDesk,
  type DeskSection,
} from '../../../packages/contracts/src/reception';

// Reception data stays in memory only. The general mobile feed can persist offline copies.
export function ReceptionDeskScreen({ controls }: { controls: () => void }) {
  const { o, online, client } = useWork();
  const [tab, open] = useState<DeskSection>('Today'),
    [selected, pick] = useState(''),
    [term, edit] = useState(''),
    [search, find] = useState('');
  const [now, tick] = useState(Date.now),
    [refresh, bump] = useState(0),
    [active, focus] = useState(AppState.currentState === 'active');
  const [result, set] = useState<{ key: string; data: ReceptionDesk; updated: number }>(),
    [error, fail] = useState(false);
  const path = deskPath(o.propertyId, tab, selected),
    key = JSON.stringify([path, search, refresh]);
  useEffect(() => {
    const clock = setInterval(() => tick(Date.now()), 1000);
    const sub = AppState.addEventListener('change', (state) => {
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
  if (!online || !active) return <Text>Reception records hidden until connected and active.</Text>;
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
        {retry}
      </>
    );
  const data = result.data,
    b = data.selected,
    clock = Date.parse(data.now) + Math.max(0, now - result.updated);
  return (
    <>
      <View style={s.card}>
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
      {!data.layout ? (
        <Text>Management must first select the reception layout in QR Admin.</Text>
      ) : (
        <>
          <View style={s.row}>
            {deskSections
              .filter((t) => t !== 'Guests' || data.guestAccess)
              .map((t) => (
                <Button
                  small
                  key={t}
                  title={t}
                  light={tab !== t}
                  onPress={() => {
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
          <Button title="Search" onPress={() => find(term.trim())} />
          {b && (
            <View style={s.card}>
              <Text style={s.cap}>
                Selected · {b.reference} · Room {b.number}
              </Text>
              <Text>
                {b.arrival} → {b.departure} · {b.state} {b.guest}
              </Text>
              <Button light title="Clear selection" onPress={() => pick('')} />
            </View>
          )}
          {data.manage && <Button title="Hotel controls" onPress={controls} />}
          {data.more && <Text>First 50 matches. Narrow your search.</Text>}
          {!data.bookings.length && (search || tab !== 'Shift') && (
            <Text>No matching reservations.</Text>
          )}
          {data.bookings.map((r) => (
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
