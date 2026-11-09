import { createFileRoute } from '@tanstack/react-router';
import { requireManagementAccess } from '../features/management/access.js';
import { MovedToQrAdmin } from '../components/moved-to-qr-admin.js';
export const Route = createFileRoute('/management/brand')({
  beforeLoad: requireManagementAccess,
  component: () => <MovedToQrAdmin path="/settings/brand" />,
});
