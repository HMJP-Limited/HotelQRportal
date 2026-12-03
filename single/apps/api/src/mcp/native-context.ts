import { AsyncLocalStorage } from 'node:async_hooks';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { randomUUID } from 'node:crypto';

// Only the fixed MCP tool registry can enter this process-local context. Match one injected
// request, including method and URL, before handing it to the normal native role guards.
const store = new AsyncLocalStorage<{
  actor: StaffUserData;
  nonce: string;
  url: string;
  method: string;
  used: boolean;
}>();
export function dispatchNative<T>(
  actor: StaffUserData,
  url: string,
  method: string,
  run: (nonce: string) => T,
) {
  const nonce = randomUUID();
  return store.run({ actor, url, method, nonce, used: false }, async () => await run(nonce));
}
export function nativeActor(req: {
  headers: Record<string, unknown>;
  url: string;
  method: string;
}) {
  const state = store.getStore();
  if (
    !state ||
    state.used ||
    req.headers['x-hotelqr-dispatch'] !== state.nonce ||
    req.url !== state.url ||
    req.method !== state.method
  )
    return;
  state.used = true;
  return state.actor;
}
