import { StaffPhoneNumberSchema } from '@hotelqr/contracts';
import type { Prisma } from '@prisma/client';
import type { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';

// Resolve from the current encrypted directory so a profile change takes effect
// immediately. Never persist a plaintext phone or choose among duplicate matches.
export async function phoneDirectory(db: Prisma.TransactionClient, phones: PhoneEncryptionService) {
  const staff = await db.user.findMany({
    where: { status: 'active', passwordHash: { not: null } },
    select: {
      id: true,
      propertyId: true,
      staffPhoneEnc: true,
      roleAssignments: { select: { role: true } },
    },
  });
  const counts = new Map<string, number>();
  const rows = staff.map(({ staffPhoneEnc, roleAssignments, ...s }) => {
    let key = '';
    if (staffPhoneEnc) {
      try {
        const parsed = StaffPhoneNumberSchema.safeParse(phones.decrypt(staffPhoneEnc));
        if (parsed.success) key = phones.blindIndex('staff-login', parsed.data);
      } catch {
        /* An unreadable contact cannot be used for sign-in. */
      }
    }
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
    return { ...s, owner: roleAssignments.some((r) => r.role === 'group_admin'), key };
  });
  return rows.map((r) => ({ ...r, ready: !!r.key && counts.get(r.key) === 1 }));
}
