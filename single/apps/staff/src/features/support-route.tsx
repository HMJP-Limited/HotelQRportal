import { redirect } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { pos } from '../desktop/bridge.js';
import { assistance } from '../lib/assistance.js';
import { currentUser } from '../lib/auth.js';
import { StaffSupport, type SupportDraft, type SupportMode } from './staff-support.js';

export function supportProperty(id: string) {
  const user = currentUser();
  if (!user) throw redirect({ to: '/login' });
  if (assistance || pos?.practice) throw redirect({ to: '/' });
  const property = id || user.roles[0]?.propertyId;
  if (!property || !user.roles.some((role) => role.propertyId === property))
    throw redirect({ to: '/' });
  return property;
}

export function SupportPage({
  propertyId,
  mode,
  draft,
}: {
  propertyId: string;
  mode: SupportMode;
  draft?: SupportDraft;
}) {
  const property = supportProperty(propertyId);
  const user = currentUser()!;
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return (
    <StaffSupport
      key={
        user.id +
        ':' +
        property +
        ':' +
        mode +
        ':' +
        (draft?.number ?? '') +
        ':' +
        (draft?.kind ?? '')
      }
      property={property}
      user={user.id}
      page={mode}
      online={online}
      initialDraft={draft}
    />
  );
}
