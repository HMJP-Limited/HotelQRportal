import { createFileRoute } from '@tanstack/react-router';
import { requireStaff } from '../lib/store-pages.js';
export const Route = createFileRoute('/accounts')({
  beforeLoad: requireStaff,
  component: () => null,
});
