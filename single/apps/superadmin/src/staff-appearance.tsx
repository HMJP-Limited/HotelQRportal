import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  STAFF_PORTAL_THEMES,
  UpdateStaffAppearanceSchema,
  type StaffAppearance,
  type StaffPortalTheme,
} from '@hotelqr/contracts';
import { ownerApi } from './api.js';

export function StaffAppearanceSettings() {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<StaffPortalTheme | null>(null);
  const appearance = useQuery({
    queryKey: ['owner-staff-appearance'],
    queryFn: async ({ signal }) =>
      UpdateStaffAppearanceSchema.parse(await ownerApi('/api/v1/staff/appearance', { signal })),
    refetchOnWindowFocus: true,
  });
  const save = useMutation({
    mutationFn: (theme: StaffPortalTheme) =>
      ownerApi<StaffAppearance>('/api/v1/staff/appearance', {
        method: 'PUT',
        body: JSON.stringify({ theme }),
      }),
    onSuccess: async (data) => {
      await queryClient.cancelQueries({ queryKey: ['owner-staff-appearance'] });
      queryClient.setQueryData(['owner-staff-appearance'], data);
      setSelected(null);
    },
  });
  return (
    <section className="owner-panel owner-appearance">
      <header>
        <h2>Staff portal appearance</h2>
        <span>Hotel-wide setting</span>
      </header>
      <p className="owner-note">
        Choose the active theme for all staff. This applies to every property in your hotel scope.
        Open staff sessions update within 30 seconds or when they regain focus.
      </p>
      {appearance.isLoading && <p role="status">Loading the saved theme…</p>}
      {appearance.isError && (
        <p className="owner-message" role="alert">
          Could not load theme settings.{' '}
          <button onClick={() => void appearance.refetch()}>Retry</button>
        </p>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (selected) save.mutate(selected);
        }}
      >
        <fieldset disabled={!appearance.data || appearance.isError || save.isPending}>
          <legend>Available staff themes</legend>
          {STAFF_PORTAL_THEMES.map((theme) => (
            <label key={theme.id}>
              <input
                type="radio"
                name="staffTheme"
                value={theme.id}
                checked={(selected ?? appearance.data?.theme) === theme.id}
                onChange={() => {
                  setSelected(theme.id);
                  save.reset();
                }}
              />
              <span>
                <strong>
                  {theme.name}
                  {appearance.data?.theme === theme.id ? ' · Active' : ''}
                </strong>
                <small>{theme.description}</small>
              </span>
            </label>
          ))}
        </fieldset>
        <button
          disabled={
            !selected || selected === appearance.data?.theme || appearance.isError || save.isPending
          }
        >
          {save.isPending ? 'Saving…' : 'Save staff portal theme'}
        </button>
        {save.isError && (
          <p className="owner-message" role="alert">
            {save.error.message} Your selection has been kept.
          </p>
        )}
        {save.isSuccess && (
          <p className="owner-message" role="status">
            Staff portal theme saved.
          </p>
        )}
      </form>
    </section>
  );
}
