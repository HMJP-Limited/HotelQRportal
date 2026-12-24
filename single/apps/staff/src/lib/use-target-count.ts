import { useQuery } from '@tanstack/react-query';
import { api } from './api.js';
export function useTargetCount(property: string, user: string, enabled: boolean) {
  const path = '/api/v1/staff/oversight/' + property + '/targets/count';
  const q = useQuery({
    queryKey: [user, path],
    queryFn: () => api<{ count: number }>(path),
    enabled: !!property && enabled,
    refetchInterval: 60000,
    gcTime: 0,
    retry: false,
  });
  return enabled && !q.isError ? (q.data?.count ?? 0) : 0;
}
