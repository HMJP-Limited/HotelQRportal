import { createFileRoute } from '@tanstack/react-router';
import { requireStaff } from '../lib/store-pages.js';
export const Route = createFileRoute('/stores')({
  beforeLoad: requireStaff,
  component: () => null,
});
