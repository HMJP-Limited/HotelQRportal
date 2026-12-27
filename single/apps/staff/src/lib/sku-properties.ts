import { useQuery } from '@tanstack/react-query';
import { api } from './api.js';

export function useSkuProperties(userId: string) {
  return useQuery({
    queryKey: ['sku-properties', userId],
    queryFn: () =>
      api<
        {
          id: string;
          name: string;
          inventory?: boolean;
          storeDuty?: boolean;
          storesOnly?: boolean;
        }[]
      >('/api/v1/staff/sku/properties'),
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: 1,
  });
}
