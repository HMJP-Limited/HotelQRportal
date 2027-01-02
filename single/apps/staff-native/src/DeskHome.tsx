import React, { useState, useEffect } from 'react';
import { View, ScrollView, BackHandler } from 'react-native';
import { Text } from './locale';
import { Button, Workspace, s } from './ui';
import { useUpdates } from './updates';
import { scope } from './policy';
import { ReceptionDeskScreen } from './ReceptionDesk';
import { HotelControls } from './HotelControls';
import { Folios } from './Payments';
import { Security } from './Admin';
import type { Client } from './client';

type Props = {
  client: Client;
  property: string;
  online: boolean;
  tick: number;
  refresh: () => void;
  notice: string;
  dismiss: () => void;
  lock: boolean;
  toggleLock: () => Promise<void>;
  remaining: number;
};
const pages = ['Reception', 'Reservations', 'Folios', 'Account'] as const;
export function DeskHome({
  client,
  property,
  online,
  tick,
  refresh,
  notice,
  dismiss,
  lock,
  toggleLock,
  remaining,
}: Props) {
  const [tab, pick] = useState<(typeof pages)[number]>('Reception');
  const [action, route] = useState<{ kind: string; booking: string }>();
  // These shared forms only consume the property. No outlet is selected or created.
  const o = {
    id: '',
    propertyId: property,
    nameI18n: { en: 'Reception' },
    isAcceptingOrders: false,
  };
  const access = scope(client.user, o);
  const last = React.useRef(0);
  useUpdates(client, online);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (tab === 'Reception') return false;
      pick('Reception');
      return true;
    });
    return () => sub.remove();
  }, [tab]);
  return (
    <Workspace.Provider
      value={{
        client,
        o,
        access,
        tick,
        online,
        refresh,
        notice,
        dismiss,
        title: tab,
        unread: 0,
        showAlerts: () => {},
        go: () => pick('Reception'),
        dirty: () => {},
        setBasket: () => {},
        selectOutlet: () => {},
      }}
    >
      <View
        style={s.fill}
        onTouchStart={() => {
          if (online && Date.now() - last.current > 20000) {
            last.current = Date.now();
            void client.clock(true).catch(() => {});
          }
        }}
      >
        <View style={[s.row, { padding: 10 }]}>
          <Text style={[s.cap, s.fill]}>
            Front Desk · {online ? 'Online' : 'Offline'}
            {remaining ? ' · ' + remaining + 's left' : ''}
          </Text>
          <Button title="Refresh" light small onPress={refresh} />
          <Button title="Sign out" light small onPress={() => client.close()} />
        </View>
        <View style={[s.row, { paddingHorizontal: 10, flexWrap: 'wrap' }]}>
          {pages.map((t) => (
            <Button
              key={t}
              title={t}
              small
              light={tab !== t}
              onPress={() => {
                route(undefined);
                pick(t);
              }}
            />
          ))}
        </View>
        <ScrollView
          key={tab}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 14, gap: 12, paddingBottom: 64 }}
        >
          {!!notice && <Text onPress={dismiss}>{notice}</Text>}
          {tab === 'Reception' && (
            <ReceptionDeskScreen
              controls={(a) => {
                route(a);
                pick('Reservations');
              }}
            />
          )}
          {tab === 'Reservations' && online && <HotelControls action={action} />}
          {tab === 'Folios' && online && <Folios />}
          {!online && (tab === 'Folios' || tab === 'Reservations') && (
            <Text>Reconnect to view current stay records.</Text>
          )}
          {tab === 'Account' && (
            <>
              <Button
                title={lock ? 'Turn off app lock' : 'Turn on app lock'}
                onPress={toggleLock}
              />
              <Security />
            </>
          )}
        </ScrollView>
      </View>
    </Workspace.Provider>
  );
}
