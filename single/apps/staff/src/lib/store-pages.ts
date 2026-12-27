import { redirect } from '@tanstack/react-router';
import { isAuthenticated } from './auth.js';
import {
  Warehouse,
  Boxes,
  Files,
  ArrowLeftRight,
  ShoppingCart,
  CalendarClock,
  ChartColumn,
  Settings2,
} from 'lucide-react';

export const storePages = [
  {
    to: '/management/inventory',
    id: 'overview',
    label: 'Store overview',
    icon: Warehouse,
    description: 'Track stock value, open documents and alerts across locations.',
  },
  {
    to: '/management/stock-levels',
    id: 'levels',
    label: 'Stock levels',
    icon: Boxes,
    description: 'Check balances, batches and low stock by location.',
  },
  {
    to: '/management/stock-documents',
    id: 'documents',
    label: 'Documents & approvals',
    icon: Files,
    description: 'Review assigned actions, outstanding requests and document history.',
  },
  {
    to: '/management/stock-movements',
    id: 'movements',
    label: 'Stock operations',
    icon: ArrowLeftRight,
    description: 'Move stock, record production and review movements and losses.',
  },
  {
    to: '/management/stock-purchasing',
    id: 'purchasing',
    label: 'Purchasing',
    icon: ShoppingCart,
    description: 'Review replenishment, supplier orders and suggested transfers.',
  },
  {
    to: '/management/stock-shifts',
    id: 'shifts',
    label: 'Shifts & counts',
    icon: CalendarClock,
    description: 'Manage counts, handovers, exceptions and closing records.',
  },
  {
    to: '/management/stock-reports',
    id: 'reports',
    label: 'Inventory reports',
    icon: ChartColumn,
    description: 'Compare periods, review costs and export stock records.',
  },
  {
    to: '/management/stock-setup',
    id: 'setup',
    label: 'Store setup',
    icon: Settings2,
    description: 'Prepare opening balances, print location labels and practise a shift.',
  },
] as const;
export type StorePage = (typeof storePages)[number];
export const storePage = (path: string) => storePages.find((p) => p.to === path);

export function requireStaff() {
  if (!isAuthenticated()) throw redirect({ to: '/login' });
}
