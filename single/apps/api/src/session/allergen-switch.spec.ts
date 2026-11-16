import { it, expect, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { SessionService } from './session.service.js';
import { AllergyChatService } from '../allergy-chat/allergy-chat.service.js';
it('preserves saved exclusions while the hotel feature is off and still updates dietary preferences', async () => {
  const db = {
    guestSession: {
      findUnique: vi.fn(async () => ({
        dietaryPref: { allergenExclusions: ['milk'] },
        outlet: { property: { allergensEnabled: false } },
      })),
      update: vi.fn(),
    },
  };
  const service = new SessionService(db as never, new ConfigService());
  expect(
    await service.updatePreferences('session', {
      allergenExclusions: [],
      dietaryRequirements: ['vegan'],
    }),
  ).toEqual({ allergenExclusions: ['milk'], dietaryRequirements: ['vegan'] });
  expect(db.guestSession.update.mock.calls[0][0].data.dietaryPref.allergenExclusions).toEqual([
    'milk',
  ]);
});
it('blocks guest and staff allergy chat while disabled without erasing historic messages', async () => {
  const row = { id: 'order', property: { allergensEnabled: false } };
  const db = {
    order: { findFirst: vi.fn(async () => row), findUnique: vi.fn(async () => row) },
    allergyMessage: { findMany: vi.fn(), create: vi.fn() },
  };
  const service = new AllergyChatService(db as never, {} as never);
  await expect(service.listForGuest('order', 'guest')).rejects.toMatchObject({
    response: { error: { code: 'ALLERGENS_DISABLED' } },
  });
  await expect(service.listForStaff('order')).rejects.toMatchObject({
    response: { error: { code: 'ALLERGENS_DISABLED' } },
  });
  expect(db.allergyMessage.findMany).not.toHaveBeenCalled();
  expect(db.allergyMessage.create).not.toHaveBeenCalled();
});
