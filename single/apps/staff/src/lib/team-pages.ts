import {
  Bell,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  PackageOpen,
  RadioTower,
} from 'lucide-react';
import { deskNames, type DeskName } from '@hotelqr/contracts';
const details = {
  'service-dispatch': [
    'Service dispatch',
    'Assign requests, route work to a team and escalate delays.',
    RadioTower,
  ],
  'my-shifts': [
    'My shifts',
    'Check your rota, share availability and arrange cover.',
    CalendarDays,
  ],
  'shift-handover': [
    'Shift handover',
    'Pass on outstanding work and confirm who has picked it up.',
    ClipboardList,
  ],
  approvals: [
    'Approvals inbox',
    'Review outstanding decisions in their original workspaces.',
    ClipboardCheck,
  ],
  notifications: [
    'Notification history',
    'Review recent order updates, team activity and report notices.',
    Bell,
  ],
  'stock-requests': [
    'My stock requests',
    'Request supplies from shared stock and track transfers to your outlet.',
    PackageOpen,
  ],
} as const;
export const teamPages = deskNames.map((id) => {
  const [label, description, icon] = details[id];
  return { to: ('/' + id) as `/${DeskName}`, id, label, description, icon };
});
export const teamPage = (path: string) => teamPages.find((x) => x.to === path);
