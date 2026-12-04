import { createFileRoute } from '@tanstack/react-router';
import { ManagementWorkspace } from '../features/management/workspace.js';
import { requireManagementAccess } from '../features/management/access.js';

export const Route = createFileRoute('/management/guest-information')({
  beforeLoad: requireManagementAccess,
  component: () => <ManagementWorkspace page="information" />,
});
