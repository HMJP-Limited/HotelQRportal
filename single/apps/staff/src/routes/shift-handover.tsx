import { createFileRoute } from '@tanstack/react-router';
import { requireStaff } from '../lib/store-pages.js';
import { TeamDesk } from '../features/team-desk.js';
export const Route = createFileRoute('/shift-handover')({
  beforeLoad: requireStaff,
  component: TeamDesk,
});
