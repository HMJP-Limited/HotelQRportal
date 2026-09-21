export interface LoyaltyProfile {
  propertyName: string;
  memberCode: string;
  name: string;
  pointsBalance: number;
  pointValueMinor: number;
  currency: string;
  guestUrl: string;
  reservationHandoffAvailable: boolean;
}

export interface LoyaltyEntry {
  id: string;
  type: string;
  points: number;
  valueMinor: number;
  reason: string | null;
  createdAt: string;
}

export interface LoyaltySession {
  accessToken: string;
  expiresAt: string;
  profile: LoyaltyProfile;
}

const configuredBase = process.env.EXPO_PUBLIC_API_URL ?? 'http://hotelqrportal-api:3001';
export const API_URL = configuredBase.replace(/\/$/, '');

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      error?: { message?: string };
    } | null;
    throw new ApiError(
      response.status,
      payload?.error?.message ?? `Request failed (${response.status})`,
    );
  }
  return response.json() as Promise<T>;
}

export function signIn(propertyCode: string, memberCode: string, pin: string) {
  return request<LoyaltySession>('/api/v1/mobile/loyalty/sessions', {
    method: 'POST',
    body: JSON.stringify({ propertyCode, memberCode, pin }),
  });
}

export function getProfile(token: string) {
  return request<LoyaltyProfile>('/api/v1/mobile/loyalty/profile', {}, token);
}

export function getEntries(token: string) {
  return request<LoyaltyEntry[]>('/api/v1/mobile/loyalty/entries', {}, token);
}

export function revokeSession(token: string) {
  return request<{ revoked: true }>('/api/v1/mobile/loyalty/session', { method: 'DELETE' }, token);
}

export function createReservationHandoff(token: string) {
  return request<{ url: string }>(
    '/api/v1/mobile/loyalty/reservation-handoff',
    { method: 'POST' },
    token,
  );
}
