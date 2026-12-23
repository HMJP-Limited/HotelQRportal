import { useQuery } from '@tanstack/react-query';
import { api } from './api.js';
export const base = '/api/v1/staff/hotel-controls';
export const useControlHotels = (id: string) =>
  useQuery({
    queryKey: ['control-hotels', id],
    queryFn: () => api<{ id: string; name: string }[]>(base),
    staleTime: 30000,
    refetchInterval: 60000,
    gcTime: 0,
    retry: false,
  });
