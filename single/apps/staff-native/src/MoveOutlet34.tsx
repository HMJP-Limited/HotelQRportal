import React, { useState, useRef } from 'react';
import { View } from 'react-native';
import { Button, Choice, Field, money, s, useFeed, useWork } from './ui';
import { Text, Alert } from './locale';
import {
  canMoveOrder,
  transferRequest,
  type MoveAccess,
  type Movable,
  type Preview34,
} from './transfer34';
export function useMoveAccess(enabled = true) {
  const { o, online, client } = useWork();
  const path =
    enabled && online && !client.localOnly && !client.profile?.lockStation
      ? '/staff/assisted-orders/move-outlet/' + o.propertyId + '/access'
      : '';
  const { data } = useFeed(path, 15000);
  return path ? (data as MoveAccess | undefined) : undefined;
}
export function MoveOutlet34({
  row,
  done,
  permission,
}: {
  row: Movable;
  done?: () => void;
  permission: MoveAccess | undefined;
}) {
  const { o, client, online, refresh } = useWork();
  if (
    !online ||
    client.localOnly ||
    !canMoveOrder(row, o.id, permission, !!client.profile?.lockStation)
  )
    return null;
  return (
    <Transfer
      key={[client.user.id, o.id, row.id, row.totalMinor, row.dueMinor].join(':')}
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
    [reason, edit] = useState(''),
    [busy, wait] = useState(false);
  const active = useRef(false);
  const path = '/staff/assisted-orders/move-outlet/' + o.propertyId;
  function reset() {
    set(undefined);
    pick('');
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
  const request = transferRequest(row, preview, target, reason);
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
      <Text style={s.small}>
        The original order taker keeps credit. Prices and fees stay the same.
      </Text>
      <Text style={s.small}>
        {preview.paid
          ? 'Only the register changes. Payments, till and service stay with the original outlet.'
          : 'The receiving outlet will route the order.'}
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
          {!!target && (
            <>
              <Field
                label="Transfer reason · 5–200 characters"
                value={reason}
                onChangeText={edit}
                maxLength={200}
              />
              <Button title="Confirm outlet transfer" disabled={!request} onPress={move} />
            </>
          )}
          <Button small light title="Cancel" onPress={reset} />
        </>
      )}
    </View>
  );
}
