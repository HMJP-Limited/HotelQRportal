export interface OfflineOperation {
  id: string;
  path: string;
  method: string;
  body?: unknown;
  queuedAt: string;
}

export function parseOfflineQueue(value: string | null): OfflineOperation[] {
  try {
    const parsed = JSON.parse(value ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is OfflineOperation =>
          item !== null &&
          typeof item === 'object' &&
          typeof item.id === 'string' &&
          typeof item.path === 'string' &&
          typeof item.method === 'string' &&
          typeof item.queuedAt === 'string',
      )
      .slice(-100);
  } catch {
    return [];
  }
}

export function serializeOfflineQueue(queue: OfflineOperation[]) {
  return JSON.stringify(queue.slice(-100));
}

export async function replayOfflineQueue(
  queue: OfflineOperation[],
  execute: (operation: OfflineOperation) => Promise<unknown>,
) {
  const remaining = [...queue];
  let completed = 0;
  while (remaining.length) {
    try {
      await execute(remaining[0]!);
      remaining.shift();
      completed += 1;
    } catch {
      break;
    }
  }
  return { completed, remaining };
}
