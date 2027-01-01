import { useEffect } from 'react';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { connectStaffRealtime } from '../../lib/realtime.js';

// The visible KDS already subscribes. Keep background and split stations event-driven too.
export function useKitchenFeed(site: string, key: QueryKey) {
  const client = useQueryClient();
  const serialized = JSON.stringify(key);
  useEffect(() => {
    if (!site) return;
    const socket = connectStaffRealtime();
    const refresh = () => {
      void client.invalidateQueries({ queryKey: JSON.parse(serialized) });
    };
    socket.on('connect', () => {
      socket.emit('join', { room: 'kitchen:' + site });
      refresh();
    });
    socket.on('order.new', refresh);
    socket.on('order.updated', refresh);
    socket.on('order.cancelled', refresh);
    return () => {
      socket.disconnect();
    };
  }, [client, site, serialized]);
}
