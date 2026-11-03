import { createFileRoute } from '@tanstack/react-router';
import { ManagementWorkspace } from '../features/management/workspace.js';
import { requireManagementAccess } from '../features/management/access.js';

export const Route = createFileRoute('/management/outlet-menu')({
  beforeLoad: requireManagementAccess,
  component: () => <ManagementWorkspace page="menu" />,
});
