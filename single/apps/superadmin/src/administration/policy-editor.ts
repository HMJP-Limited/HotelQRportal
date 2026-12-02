import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ownerApi } from '../api.js';
import { useWorkspace } from './context.js';
import type { Property } from './types.js';

/** Shared draft lifecycle for property policies that replace a complete saved policy. */
export function usePolicyEditor<T>({
  read,
  equal,
  endpoint,
  patch,
}: {
  read: (property: Property) => T;
  equal: (a: T, b: T) => boolean;
  endpoint: string;
  patch: (result: unknown, submitted: T) => Partial<Property>;
}) {
  const { currentProperty, propertyId, setDirty, mutate } = useWorkspace();
  const client = useQueryClient();
  const [editor, setEditor] = useState(() => {
    const base = read(currentProperty);
    return { base, draft: base };
  });
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const dirty = !equal(editor.base, editor.draft);
  const conflict = dirty && !equal(editor.base, read(currentProperty));
  // Keep the navigation guard in sync before the updated form becomes interactive.
  useLayoutEffect(() => setDirty(dirty), [dirty, setDirty]);
  useEffect(() => {
    const next = read(currentProperty);
    setEditor((previous) =>
      equal(previous.base, previous.draft) && !equal(previous.base, next)
        ? { base: next, draft: next }
        : previous,
    );
  }, [currentProperty, read, equal]);
  useEffect(() => {
    const navigate = (event: Event) => {
      if (inFlight.current) event.preventDefault();
    };
    const unload = (event: BeforeUnloadEvent) => {
      if (inFlight.current) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('hotelqr:before-admin-navigation', navigate);
    window.addEventListener('beforeunload', unload);
    return () => {
      window.removeEventListener('hotelqr:before-admin-navigation', navigate);
      window.removeEventListener('beforeunload', unload);
    };
  }, []);
  function change(draft: T) {
    setEditor((previous) => ({ ...previous, draft }));
    setSaved(false);
    setError('');
    if (mutate.error) mutate.reset();
  }
  function reset() {
    const next = read(currentProperty);
    setEditor({ base: next, draft: next });
    setError('');
    setSaved(false);
    mutate.reset();
  }
  async function submit(body: unknown, submitted = editor.draft) {
    if (inFlight.current || mutate.isPending || !dirty || conflict) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const fresh = await ownerApi<Property>(`/api/v1/admin/properties/${propertyId}`);
      client.setQueryData(['admin-property', propertyId], fresh);
      if (!equal(editor.base, read(fresh))) {
        setError(
          'The saved policy changed while you were editing. Load the latest policy before saving.',
        );
        return;
      }
      const result = await mutate.mutateAsync({
        path: `/api/v1/admin/properties/${propertyId}/${endpoint}`,
        method: 'PUT',
        body,
      });
      const accepted = {
        ...(client.getQueryData<Property>(['admin-property', propertyId]) ?? fresh),
        ...patch(result, submitted),
      };
      client.setQueryData(['admin-property', propertyId], accepted);
      const next = read(accepted);
      setEditor({ base: next, draft: next });
      setSaved(true);
    } catch (caught) {
      setError(
        `${caught instanceof Error ? caught.message : 'Unable to save the policy.'} Your draft is still available. Review it and try again.`,
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return {
    ...editor,
    dirty,
    conflict,
    busy: busy || mutate.isPending,
    saved,
    error,
    change,
    reset,
    submit,
  };
}
