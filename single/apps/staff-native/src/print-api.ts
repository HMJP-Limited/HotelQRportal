import type { Client } from './client';

// The shared print rules use the portal's /api/v1 prefix. Native sessions
// supply their own credentials and base path through Client.api.
let active: Client | undefined;
export function bindPrintSession(client: Client) {
  active = client;
  return () => {
    if (active === client) active = undefined;
  };
}

export async function api(path: string) {
  const client = active;
  if (!client || !/^\/api\/v1\/staff\/mobile\/printing\/[\w-]+\/rules$/.test(path))
    throw new Error('Sign in to check outlet printing rules.');
  const rules = await client.api(path.slice('/api/v1'.length));
  if (active !== client) throw new Error('The printing session changed.');
  return rules;
}
