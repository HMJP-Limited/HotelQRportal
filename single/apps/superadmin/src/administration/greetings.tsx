import { GreetingsWorkspace } from '@hotelqr/report-ui/greetings';
import { ownerApi } from '../api.js';
import { NotificationWorkspace } from './notification-layout.js';
import type { OwnerSection } from './navigation-data.js';
export function GreetingsPage({
  propertyId,
  navigate,
}: {
  propertyId: string;
  navigate: (s: OwnerSection) => void;
}) {
  return (
    <NotificationWorkspace page="notifications/greetings" navigate={navigate}>
      <GreetingsWorkspace
        key={propertyId}
        propertyId={propertyId}
        request={ownerApi}
        settings={() => navigate('notifications/email')}
      />
    </NotificationWorkspace>
  );
}
