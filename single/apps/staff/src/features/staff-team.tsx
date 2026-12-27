import { StaffDirectory } from '@hotelqr/report-ui/staff-team';
import { api } from '../lib/api.js';
import { currentUser } from '../lib/auth.js';

export function StaffTeam({ property, outletId }: { property: string; outletId?: string }) {
  return (
    <StaffDirectory
      property={property}
      outletId={outletId}
      actor={currentUser()!.id}
      request={api}
      downloadReport={async (url, kind, ids, site) =>
        (await import('./staff-pdf.js')).staffPdf(url, kind, ids, site)
      }
    />
  );
}
