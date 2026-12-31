import { z } from '../zod.js';

export const OperationsQuerySchema = z
  .object({
    propertyId: z.string().uuid(),
    window: z.enum(['current', 'older', 'all']).default('current'),
    outletId: z.string().uuid().optional(),
    status: z
      .enum(['all', 'placed', 'accepted', 'preparing', 'ready', 'out_for_delivery'])
      .default('all'),
    risk: z.enum(['all', 'attention', 'breached']).default('all'),
    search: z.string().trim().max(80).default(''),
    sort: z.enum(['oldest', 'newest']).default('oldest'),
    page: z.coerce.number().int().min(1).max(100000).default(1),
  })
  .strict();
export type OperationsQuery = z.infer<typeof OperationsQuerySchema>;

export interface OperationsOrder {
  id: string;
  number: string;
  outletId: string;
  status: string;
  placedAt: string;
  paidAt?: string | null;
  postedAt?: string | null;
  clockState?: string;
  scheduledFor: string | null;
  releaseAt: string | null;
  acceptedAt: string | null;
  readyAt: string | null;
  outAt: string | null;
  totalMinor: number;
  currency: string;
  paymentMethod: string;
  room: { number: string } | null;
  table: { label: string } | null;
  outlet: { id: string; nameI18n: Record<string, string>; leadTimeMinutes: number };
  items: Array<{
    id: string;
    quantity: number;
    status: string;
    unitPriceMinor: number;
    linePriceMinor: number;
    name: string;
    notes: string | null;
  }>;
  itemCount: number;
  notes: string | null;
  ageSeconds: number;
  targetSeconds: number;
  sla: 'on_track' | 'at_risk' | 'breached' | 'scheduled';
}
export interface OperationsBoard {
  generatedAt: string;
  propertyId: string;
  propertyName: string;
  summary: {
    current: number;
    older: number;
    ready: number;
    attention: number;
    breached: number;
    pendingApprovals: number;
    openRequests: number;
  };
  outlets: Array<{
    id: string;
    nameI18n: Record<string, string>;
    type: string;
    status: string;
    accepting: boolean;
    pausedReason: string | null;
    leadTimeMinutes: number;
    current: number;
    older: number;
  }>;
  orders: OperationsOrder[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
  filters: OperationsQuery;
}
