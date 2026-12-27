import { createFileRoute, redirect } from '@tanstack/react-router';
import { isAuthenticated } from '../lib/auth.js';
import { assistance } from '../lib/assistance.js';
import { pos } from '../desktop/bridge.js';
import { MyAccessPage } from '../features/my-access.js';

export const Route = createFileRoute('/my-access')({
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
    if (assistance || pos?.practice) throw redirect({ to: '/' });
  },
  component: MyAccessPage,
});
