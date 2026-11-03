import { createFileRoute, redirect } from '@tanstack/react-router';
import { requireManagementAccess } from '../features/management/access.js';

export const Route = createFileRoute('/catalog')({
  beforeLoad: () => {
    requireManagementAccess();
    throw redirect({ to: '/management/outlets', replace: true });
  },
});
