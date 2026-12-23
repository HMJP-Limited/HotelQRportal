import { createFileRoute } from '@tanstack/react-router';
import { requireStaff } from '../lib/store-pages.js';
import { TeamDesk } from '../features/team-desk.js';
export const Route = createFileRoute('/my-shifts')({
  beforeLoad: requireStaff,
  component: TeamDesk,
});
