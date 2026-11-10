import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ownerApi } from '../api.js';
import { useWorkspace } from './context.js';
import { useSettingsGuard } from './settings-studio.js';

type Validation = { success: true } | { success: false; errors: Record<string, string> };
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Own a draft without remounting the editor when its saved query refreshes. */
export function usePaymentDraft<T extends object, S>({
  data,
  read,
  normalize,
  validate,
  path,
  queryKey,
  mergeIntegration = false,
  write,
}: {
  data: S;
  read: (source: S) => T;
  normalize: (draft: T) => T;
  validate: (draft: T) => Validation;
  path: string;
  queryKey: string[];
  mergeIntegration?: boolean;
  write?: (draft: T) => object;
}) {
  const { mutate, setDirty } = useWorkspace();
  const client = useQueryClient();
  const [editor, setEditor] = useState(() => ({ base: read(data), draft: read(data) }));
  const [errors, setErrors] = useState<Record<string, string>>({}),
    [error, setError] = useState(''),
    [saved, setSaved] = useState(false),
    [checking, setChecking] = useState(false);
  const inFlight = useRef(false),
    errorRef = useRef<HTMLDivElement>(null);
  const dirty = !equal(normalize(editor.base), normalize(editor.draft));
  const conflict = dirty && !equal(editor.base, read(data));
  const busy = checking || mutate.isPending;
  useSettingsGuard(false, busy);
  useEffect(() => setDirty(dirty), [dirty, setDirty]);
  useEffect(() => {
    const next = read(data);
    setEditor((previous) =>
      equal(normalize(previous.base), normalize(previous.draft))
        ? { base: next, draft: next }
        : previous,
    );
  }, [data, read, normalize]);
  function change(patch: Partial<T>) {
    if (inFlight.current) return;
    setEditor((previous) => ({ ...previous, draft: { ...previous.draft, ...patch } }));
    setErrors({});
    setError('');
    setSaved(false);
  }
  function reset() {
    if (inFlight.current) return;
    const next = read(data);
    setEditor({ base: next, draft: next });
    setErrors({});
    setError('');
    setSaved(false);
    mutate.reset();
  }
  function check() {
    if (inFlight.current || busy || !dirty || conflict) return false;
    const result = validate(normalize(editor.draft));
    if (!result.success) {
      setErrors(result.errors);
      requestAnimationFrame(() => errorRef.current?.focus());
      return false;
    }
    setErrors({});
    return true;
  }
  async function save() {
    if (!check()) return false;
    inFlight.current = true;
    setChecking(true);
    setError('');
    try {
      const fresh = await ownerApi<S>(path);
      client.setQueryData(queryKey, fresh);
      if (!equal(editor.base, read(fresh))) {
        setError('The saved configuration changed. Load the latest settings before saving.');
        return false;
      }
      const normalized = normalize(editor.draft);
      const body = write ? write(normalized) : normalized;
      const result = await mutate.mutateAsync({ path, method: 'PUT', body, mergeIntegration });
      // The API returns the authoritative saved record. A successful empty response from
      // a compatible server can still be represented using the submitted settings.
      const accepted = result && typeof result === 'object' ? result : {};
      const next = read({ ...fresh, ...body, ...accepted });
      client.setQueryData(queryKey, { ...fresh, ...body, ...accepted });
      setEditor({ base: next, draft: next });
      setSaved(true);
      return true;
    } catch (reason) {
      setError(
        `${reason instanceof Error ? reason.message : 'Unable to save settings.'} Your draft has been kept for retry.`,
      );
      return false;
    } finally {
      inFlight.current = false;
      setChecking(false);
    }
  }
  return {
    draft: editor.draft,
    base: editor.base,
    dirty,
    busy,
    conflict,
    errors,
    error,
    saved,
    errorRef,
    change,
    reset,
    check,
    save,
  };
}
