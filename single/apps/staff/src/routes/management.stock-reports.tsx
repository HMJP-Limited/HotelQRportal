import { createFileRoute } from '@tanstack/react-router';
import { requireStaff } from '../lib/store-pages.js';
import { Inventory } from '../features/inventory.js';

export const Route = createFileRoute('/management/stock-reports')({
  beforeLoad: requireStaff,
  component: Inventory,
});
