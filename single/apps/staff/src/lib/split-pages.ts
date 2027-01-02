import {
  ChartColumn,
  ArrowRightLeft,
  ClipboardCheck,
  LayoutDashboard,
  ArrowDownLeft,
  ArrowUpRight,
  UserRoundSearch,
  Wallet,
  Receipt,
} from 'lucide-react';

export const splitPages = [
  { to: '/split-dashboard', label: 'Split dashboard', icon: LayoutDashboard },
  { to: '/split-incoming', label: 'Incoming orders', icon: ArrowDownLeft },
  { to: '/split-outgoing', label: 'Outgoing orders', icon: ArrowUpRight },
  { to: '/split-orders', label: 'Split order history', icon: ArrowRightLeft },
  { to: '/split-actions', label: 'Order actions', icon: ClipboardCheck },
  { to: '/split-sales', label: 'Split sales', icon: Receipt },
  { to: '/split-unassigned', label: 'Unassigned sales', icon: UserRoundSearch },
  { to: '/split-collections', label: 'Collections', icon: Wallet },
  { to: '/split-reconciliation', label: 'Reconciliation', icon: ClipboardCheck },
  { to: '/split-reports', label: 'Split reports', icon: ChartColumn },
] as const;
export type SplitPagePath = (typeof splitPages)[number]['to'];
