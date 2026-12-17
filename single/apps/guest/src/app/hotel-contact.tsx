import type { BrandIdentity } from '@hotelqr/contracts';

export function HotelContact({
  hotel,
  showName = true,
}: {
  hotel?: BrandIdentity;
  showName?: boolean;
}) {
  if (!hotel) return null;
  const { address, phone, email, websiteUrl, displayName } = hotel;
  return (
    <address
      style={{
        fontStyle: 'normal',
        textAlign: 'center',
        fontSize: '0.875rem',
        lineHeight: 1.55,
        overflowWrap: 'anywhere',
        padding: '1rem 0',
        display: 'grid',
        gap: '0.3rem',
      }}
    >
      {showName && <strong>{displayName}</strong>}
      {address && <span>{address}</span>}
      {(phone || email || websiteUrl) && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'center',
            gap: '0.4rem 1rem',
          }}
        >
          {phone && <a href={'tel:' + phone.replace(/[^+0-9]/g, '')}>{phone}</a>}
          {email && <a href={'mailto:' + email}>{email}</a>}
          {websiteUrl && (
            <a href={websiteUrl} target="_blank" rel="noopener noreferrer">
              {new URL(websiteUrl).hostname}
            </a>
          )}
        </div>
      )}
    </address>
  );
}
