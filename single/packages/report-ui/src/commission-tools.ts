export function draftNumbers(
  lines: string[],
  column: number,
  prefix: string,
  first: string,
  reserved: string[],
) {
  if (
    column < 0 ||
    !/^[a-zA-Z0-9-]{1,10}$/.test(prefix) ||
    !/^\d{1,7}$/.test(first) ||
    Number(first) < 1
  )
    throw Error('Use a short alphanumeric prefix and a positive starting number.');
  const used = new Set(
    [...reserved, ...lines.map((x) => x.split('\t')[column] || '')].map((x) =>
      x.trim().toUpperCase(),
    ),
  );
  let n = Number(first);
  return lines.map((line) => {
    const cells = line.split('\t');
    if (!cells[column]?.trim()) {
      let candidate: string;
      do {
        candidate = prefix.toUpperCase() + String(n++).padStart(first.length, '0');
      } while (used.has(candidate));
      cells[column] = candidate;
      used.add(candidate);
    }
    return cells.join('\t');
  });
}
export async function syncPunches(keys: string[], sync: (key: string) => Promise<void>) {
  let submitted = 0,
    held = 0;
  for (const key of keys) {
    if (!navigator.onLine) {
      held += keys.length - submitted - held;
      break;
    }
    try {
      await sync(key);
      submitted++;
    } catch {
      held++;
    }
  }
  return { submitted, held };
}
export function capturedTime(key: string) {
  try {
    return Number(JSON.parse(localStorage.getItem(key) || '{}').captured) || 0;
  } catch {
    return 0;
  }
}
