import React, { useState, useRef } from 'react';
import { View } from 'react-native';
import { Button, Choice, Field, money, s, useWork } from './ui';
import { Text, Alert } from './locale';
import { canMoveOrder, transferRequest, type Movable, type Preview34 } from './transfer34';
export function MoveOutlet34({ row, done }: { row: Movable; done?: () => void }) {
  const { o, client, online, refresh } = useWork();
  if (
    !online ||
    client.localOnly ||
    !canMoveOrder(row, o.propertyId, o.id, client.user.roles, !!client.profile?.lockStation)
  )
    return null;
  return (
    <Transfer
      key={[client.user.id, o.id, row.id, row.totalMinor].join(':')}
      row={row}
      done={() => {
        refresh();
        done?.();
      }}
    />
  );
}
function Transfer({ row, done }: { row: Movable; done: () => void }) {
  const { client, o } = useWork();
  const [preview, set] = useState<Preview34>(),
    [target, pick] = useState(''),
    [person, assign] = useState(''),
    [reason, edit] = useState(''),
    [busy, wait] = useState(false);
  const active = useRef(false);
  const path = '/staff/assisted-orders/move-outlet/' + o.propertyId;
  function reset() {
    set(undefined);
    pick('');
    assign('');
    edit('');
  }
  async function load(destination: string) {
    if (active.current) return;
    active.current = true;
    wait(true);
    reset();
    try {
      const data: Preview34 = await client.api(path, {
        id: row.id,
        source: o.id,
        destination: destination || undefined,
      });
      if (
        data.total !== row.totalMinor ||
        (destination && !data.outlets.some((x) => x.id === destination))
      )
        throw Error('Refresh orders before retrying');
      set(data);
      pick(destination);
    } finally {
      wait(false);
      active.current = false;
    }
  }
  if (!preview)
    return <Button small light disabled={busy} title="Move outlet" onPress={() => load('')} />;
  const request = transferRequest(row, preview, target, person, reason);
  async function move() {
    if (!request || active.current) return;
    active.current = true;
    wait(true);
    try {
      const result = await client.api(path, request);
      if (result?.moved !== true) throw Error('Refresh orders before retrying');
      Alert.alert('Order moved', row.number);
      done();
    } catch (e) {
      reset();
      done();
      throw e;
    } finally {
      active.current = false;
      wait(false);
    }
  }
  return (
    <View style={s.card}>
      <Text style={s.h}>Move outlet</Text>
      <Text style={s.text}>
        #{row.number} · {money(row.totalMinor, row.currency)}
      </Text>
      <Text style={s.small}>Original prices and fees stay on this order.</Text>
      <Text style={s.small}>
        {preview.room
          ? 'The room stays attached.'
          : preview.table
            ? 'The table will be released for pickup.'
            : 'Pickup remains selected.'}
      </Text>
      {preview.tickets > 0 && <Text style={s.small}>Unstarted tickets will be replaced.</Text>}
      {!busy && (
        <>
          {preview.outlets.length ? (
            <Choice
              label="Receiving outlet"
              value={target}
              items={preview.outlets}
              set={(id) => {
                void load(id).catch((e) => Alert.alert('Move outlet', e.message));
              }}
            />
          ) : (
            <Text style={s.text}>No eligible outlet</Text>
          )}
          {!!target &&
            (preview.staff.length ? (
              <>
                <Choice label="Receiving staff" value={person} items={preview.staff} set={assign} />
                <Field
                  label="Transfer reason · 5–200 characters"
                  value={reason}
                  onChangeText={edit}
                  maxLength={200}
                />
                <Button title="Confirm outlet transfer" disabled={!request} onPress={move} />
              </>
            ) : (
              <Text style={s.text}>No eligible order takers</Text>
            ))}
          <Button small light title="Cancel" onPress={reset} />
        </>
      )}
    </View>
  );
}
