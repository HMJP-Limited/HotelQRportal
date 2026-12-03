import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  STAFF_PORTAL_THEMES,
  staffPortalDesign,
  UpdateStaffAppearanceSchema,
  type StaffAppearance,
  type StaffPortalTheme,
} from '@hotelqr/contracts';
import { ownerApi } from './api.js';

export function StaffAppearanceSettings({
  onDirtyChange,
  onBusyChange,
}: { onDirtyChange?: (dirty: boolean) => void; onBusyChange?: (busy: boolean) => void } = {}) {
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
  const dirty = Boolean(selected && selected !== appearance.data?.theme);
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);
  useEffect(() => {
    onBusyChange?.(save.isPending);
    return () => onBusyChange?.(false);
  }, [save.isPending, onBusyChange]);
  const active = staffPortalDesign(appearance.data?.theme);
  const families = [...new Set(STAFF_PORTAL_THEMES.map((theme) => theme.family))];
  return (
    <section className="owner-panel owner-appearance">
      <header>
        <h2>Staff portal appearance</h2>
        <span>Hotel-wide setting</span>
      </header>
      <p className="owner-note">
        Choose the active theme for all staff. This applies to every property in your hotel scope.
        Open staff sessions update within 30 seconds or when they regain focus. Authentication
        themes are managed separately below.
      </p>
      {appearance.isLoading && <LoadingSkeleton label="Loading the saved theme…" />}
      {appearance.isError && (
        <p className="owner-message" role="alert">
          Could not load theme settings.{' '}
          <button onClick={() => void appearance.refetch()}>Retry</button>
        </p>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (selected && dirty && !save.isPending && appearance.data && !appearance.isError)
            save.mutate(selected);
        }}
      >
        {appearance.data && (
          <p className="owner-theme-active" role="status">
            Active staff theme: <strong>{active.name}</strong>
          </p>
        )}
        {families.map((family) => (
          <fieldset
            key={family}
            disabled={!appearance.data || appearance.isError || save.isPending}
          >
            <legend>{family}</legend>
            {STAFF_PORTAL_THEMES.filter((theme) => theme.family === family).map((theme) => (
              <label className="owner-theme-choice" key={theme.id}>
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
                <span className="owner-theme-choice__body">
                  <span
                    className={`owner-theme-preview owner-theme-preview--${theme.id}`}
                    data-family={theme.family}
                    data-nav={theme.navigation}
                    data-layout={theme.layout}
                    aria-hidden="true"
                  >
                    <span className="owner-theme-preview__nav">
                      <b>HQ</b>
                      <i />
                      <i />
                      <i />
                      <i />
                    </span>
                    <span className="owner-theme-preview__workspace">
                      <span className="owner-theme-preview__header" />
                      <span className="owner-theme-preview__heading" />
                      <span className="owner-theme-preview__metrics">
                        <i />
                        <i />
                        <i />
                        <i />
                      </span>
                      <span className="owner-theme-preview__content">
                        <i />
                        <i />
                        <i />
                        <i />
                        <i />
                        <i />
                      </span>
                    </span>
                  </span>
                  <strong>
                    {theme.name}
                    {appearance.data?.theme === theme.id ? ' · Active' : ''}
                  </strong>
                  <small>{theme.description}</small>
                  <span className="owner-theme-layout">
                    {theme.navigation === 'rail'
                      ? 'Icon navigation'
                      : theme.navigation === 'compact'
                        ? 'Compact navigation'
                        : 'Full navigation'}{' '}
                    ·{' '}
                    {theme.layout === 'board'
                      ? 'Service board'
                      : theme.layout === 'cards'
                        ? 'Order cards'
                        : 'Order register'}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
        ))}
        <button
          disabled={
            !selected || selected === appearance.data?.theme || appearance.isError || save.isPending
          }
        >
          {save.isPending ? 'Saving…' : 'Save staff portal theme'}
        </button>
        {dirty && (
          <button
            type="button"
            className="studio-cancel"
            disabled={save.isPending}
            onClick={() => {
              setSelected(null);
              save.reset();
            }}
          >
            Cancel dashboard selection
          </button>
        )}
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
