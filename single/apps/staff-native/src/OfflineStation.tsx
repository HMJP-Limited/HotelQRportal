import React, { useState, useEffect } from 'react';
import { AppState, ScrollView, View } from 'react-native';
import { Text } from './locale';
import { Button, s, Workspace } from './ui';
import { Order, Outbox } from './Order';
import { CountSheet, prepared } from './CountSheet';
import { OfflineTill } from './Till31';
import { scope } from './policy';
import type { Client } from './client';
import { useConnection } from './connection';
export function OfflineStation({ c }: { c: Client }) {
  const o = c.outlets[0]!,
    access = scope(c.user, o);
  const [tick, bump] = useState(0),
    [tab, show] = useState('Order'),
    [basket, setBasket] = useState<{ count: number; amount: string; open?: () => void }>({
      count: 0,
      amount: '',
    });
  const connection = useConnection();
  useEffect(() => {
    if (connection.status === 'online') c.lockSession();
  }, [connection.status, c]);
  const refresh = () => bump((n) => n + 1);
  useEffect(() => {
    c.onChange = refresh;
    let last = Date.now(),
      touch = last;
    const timer = setInterval(() => {
      const now = Date.now();
      if (now >= c.deadline || now < last || now - touch >= 300000) c.lockSession();
      last = now;
    }, 1000);
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'background') c.lockSession();
    });
    c.touchOffline = () => {
      touch = Date.now();
    };
    return () => {
      clearInterval(timer);
      listener.remove();
    };
  }, [c]);
  const noop = () => {};
  return (
    <Workspace.Provider
      value={{
        o,
        client: c,
        online: false,
        access,
        tick,
        refresh,
        setBasket,
        dirty: noop,
        go: noop,
        unread: 0,
        showAlerts: noop,
        notice: '',
        dismiss: noop,
        title: 'Offline',
        selectOutlet: noop,
      }}
    >
      <View style={[s.fill, { padding: 10, gap: 8 }]} onTouchStart={() => c.touchOffline()}>
        <Text style={s.h}>
          {o.nameI18n.en} · {c.user.name}
        </Text>
        <Text style={s.small}>
          {connection.status === 'online'
            ? 'Connection restored. Sign in online to sync.'
            : 'Offline · Unpaid orders only'}{' '}
          · {new Date(c.deadline).toLocaleTimeString()}
        </Text>
        <View style={s.row}>
          {[
            'Order',
            'Saved',
            ...(!c.profile?.lockStation && prepared(c, o) ? ['Counts'] : []),
            ...(access.has('cashier') ? ['Offline till'] : []),
          ].map((v) => (
            <Button key={v} small light={tab !== v} title={v} onPress={() => show(v)} />
          ))}
          <Button small title="Lock or switch staff" light onPress={() => c.lockSession()} />
          <Button small title="Sign out" light onPress={() => c.close()} />
        </View>
        {tab === 'Order' ? (
          <Order />
        ) : (
          <ScrollView contentContainerStyle={{ gap: 12 }}>
            {tab === 'Counts' ? (
              <CountSheet />
            ) : tab === 'Saved' ? (
              <>
                <Text style={s.h}>Saved · {c.jobs(o).length}</Text>
                <Outbox />
              </>
            ) : (
              <OfflineTill />
            )}
          </ScrollView>
        )}
        {tab === 'Order' && basket.open && (
          <Button title={'Review order · ' + basket.amount} onPress={basket.open} />
        )}
      </View>
    </Workspace.Provider>
  );
}
