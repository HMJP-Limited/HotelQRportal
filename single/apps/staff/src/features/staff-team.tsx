import { StaffDirectory } from '@hotelqr/report-ui/staff-team';
import { api } from '../lib/api.js';
import { currentUser } from '../lib/auth.js';

export function StaffTeam({ property }: { property: string }) {
  return <StaffDirectory property={property} actor={currentUser()!.id} request={api} />;
}
