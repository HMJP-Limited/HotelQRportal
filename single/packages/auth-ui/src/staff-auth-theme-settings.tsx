import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  STAFF_AUTH_THEMES,
  LEGACY_STAFF_AUTH_THEMES,
  UpdateStaffAuthAppearanceSchema,
  type StaffAuthTheme,
} from '@hotelqr/contracts';
import './styles.css';

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
export function StaffAuthThemeSettings({
  request,
  staffOrigin = '',
  onDirtyChange,
  onBusyChange,
  scopeKey = 'hotel',
}: {
  request: Request;
  staffOrigin?: string;
  onDirtyChange?: (dirty: boolean) => void;
  onBusyChange?: (busy: boolean) => void;
  scopeKey?: string;
}) {
  const client = useQueryClient();
  const key = ['staff-auth-appearance', scopeKey];
  const [selected, setSelected] = useState<StaffAuthTheme | null>(null);
  const settings = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) =>
      UpdateStaffAuthAppearanceSchema.parse(
        await request('/api/v1/staff/auth-appearance', { signal, cache: 'no-store' }),
      ),
    refetchOnWindowFocus: true,
  });
  const active = settings.data?.theme;
  const choice = selected ?? active;
  const dirty = Boolean(selected && selected !== active);
  const save = useMutation({
    mutationFn: async (theme: StaffAuthTheme) =>
      UpdateStaffAuthAppearanceSchema.parse(
        await request('/api/v1/staff/auth-appearance', {
          method: 'PUT',
          body: JSON.stringify({ theme }),
        }),
      ),
    onSuccess: async (data) => {
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, data);
      await client.invalidateQueries({ queryKey: ['staff-public-auth-presentation'] });
      setSelected(null);
    },
  });
  useEffect(() => {
    onDirtyChange?.(dirty || save.isPending);
    return () => onDirtyChange?.(false);
  }, [dirty, save.isPending, onDirtyChange]);
  useEffect(() => {
    onBusyChange?.(save.isPending);
    return () => onBusyChange?.(false);
  }, [save.isPending, onBusyChange]);
  useEffect(() => {
    if (!dirty && !save.isPending) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, save.isPending]);
  const featuredThemes = [
    ...LEGACY_STAFF_AUTH_THEMES.map((theme) => ({ ...theme, previewNumber: null })),
    ...STAFF_AUTH_THEMES,
  ];
  const activeName = [...STAFF_AUTH_THEMES, ...LEGACY_STAFF_AUTH_THEMES].find(
    (t) => t.id === active,
  )?.name;
  const preview = (id: string) =>
    `${staffOrigin.replace(/\/$/, '')}/login?theme=${encodeURIComponent(id)}`;
  return (
    <section className="auth-theme-settings" aria-labelledby="auth-theme-settings-title">
      <header>
        <div>
          <h2 id="auth-theme-settings-title">Staff authentication theme</h2>
          <p>
            Choose the design for sign-in, authenticator setup, verification and account access.
            Saving applies it to the hotel’s staff portal.
          </p>
        </div>
        {activeName && (
          <span className="auth-theme-active" role="status">
            Active: {activeName}
          </span>
        )}
      </header>
      <p className="auth-theme-note">
        Preview a design in a new tab before saving. The dashboard has its own appearance setting.
      </p>
      {settings.isLoading && <p role="status">Loading authentication themes…</p>}
      {settings.isError && (
        <p role="alert">
          Could not load authentication themes.{' '}
          <button type="button" onClick={() => void settings.refetch()}>
            Retry
          </button>
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (choice && dirty && !save.isPending && !settings.isError && active)
            save.mutate(choice);
        }}
      >
        <fieldset disabled={!active || settings.isError || save.isPending}>
          <legend>Authentication designs</legend>
          <div className="auth-theme-grid">
            {featuredThemes.map((theme) => (
              <div
                className={`auth-theme-option ${choice === theme.id ? 'is-selected' : ''}`}
                key={theme.id}
              >
                <label>
                  <span className="auth-theme-mini" data-auth-mini={theme.id} aria-hidden="true">
                    <span className="auth-theme-mini-story">
                      <b>HQ</b>
                      <i />
                      <i />
                      <i />
                    </span>
                    <span className="auth-theme-mini-form">
                      <b />
                      <i />
                      <i />
                      <em />
                    </span>
                  </span>
                  <span className="auth-theme-option-title">
                    <input
                      type="radio"
                      name="staffAuthTheme"
                      value={theme.id}
                      checked={choice === theme.id}
                      onChange={() => {
                        setSelected(theme.id);
                        save.reset();
                      }}
                    />
                    <strong>
                      {theme.previewNumber ? `${theme.previewNumber}. ` : ''}
                      {theme.name}
                    </strong>
                    {active === theme.id && <small>Active</small>}
                  </span>
                  <span className="auth-theme-description">{theme.description}</span>
                </label>
                <a
                  href={preview(theme.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Preview ${theme.name} in a new tab`}
                >
                  Preview design ↗
                </a>
              </div>
            ))}
          </div>
        </fieldset>
        <div className="auth-theme-actions">
          <button type="submit" disabled={!dirty || save.isPending || settings.isError}>
            {save.isPending ? 'Saving…' : 'Save authentication theme'}
          </button>
          {dirty && (
            <button
              type="button"
              disabled={save.isPending}
              onClick={() => {
                setSelected(null);
                save.reset();
              }}
            >
              Cancel selection
            </button>
          )}
        </div>
        {save.isError && (
          <p role="alert">
            {save.error.message} Your selection has been kept. Please retry saving.
          </p>
        )}
        {save.isSuccess && (
          <p role="status">
            Authentication theme saved. New visits to staff sign-in use this design.
          </p>
        )}
      </form>
    </section>
  );
}
