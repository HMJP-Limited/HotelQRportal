import { staffPalettes, type DeskPolicy } from '@hotelqr/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Palette, RefreshCw } from 'lucide-react';
import { api } from '../lib/api.js';

type Theme = 'accounts' | 'stores';
type Preference = { theme: Theme | null };
const url = '/api/v1/staff/workspace-theme';

function cachedPreference(key: string): Preference | undefined {
  try {
    const theme = localStorage.getItem(key);
    return theme === 'accounts' || theme === 'stores' ? { theme } : undefined;
  } catch {
    return undefined;
  }
}

export function useWorkspaceTheme(
  userId: string,
  fallback: Theme,
  propertyId: string,
  policy: DeskPolicy,
) {
  const names = {
    accounts:
      policy.themes.accounts.palette === 'blue'
        ? 'Accounts blue'
        : 'Accounts ' + staffPalettes[policy.themes.accounts.palette].name,
    stores:
      policy.themes.stores.palette === 'teal'
        ? 'Stores teal'
        : 'Stores ' + staffPalettes[policy.themes.stores.palette].name,
  };
  const start = policy.workspace === 'automatic' ? fallback : policy.workspace;
  const client = useQueryClient();
  const queryKey = ['workspace-theme', userId, propertyId];
  const cacheKey = 'workspace-theme.' + userId;
  const saved = useQuery({
    queryKey,
    queryFn: ({ signal }) => api<Preference>(url, { signal, cache: 'no-store' }),
    // This device may be shared. Paint this user's last confirmed choice, then
    // recheck with the server on entry, on focus and while this workspace is open.
    initialData: () => cachedPreference(cacheKey),
    initialDataUpdatedAt: 0,
    refetchOnWindowFocus: 'always',
    refetchInterval: 60_000,
    retry: 1,
  });
  useEffect(() => {
    if (!saved.isSuccess || !saved.dataUpdatedAt) return;
    try {
      if (saved.data.theme) localStorage.setItem(cacheKey, saved.data.theme);
      else localStorage.removeItem(cacheKey);
    } catch {
      // Private sessions can still use the server preference.
    }
  }, [cacheKey, saved.data, saved.dataUpdatedAt, saved.isSuccess]);

  const change = useMutation({
    // Never replay a preference under the next employee's session on a shared till.
    networkMode: 'always',
    retry: false,
    mutationFn: async (theme: Theme) => {
      const result = await api<Preference>(url, {
        method: 'PATCH',
        cache: 'no-store',
        body: JSON.stringify({ theme, propertyId }),
      });
      if (result?.theme !== theme) throw new Error('Unconfirmed workspace preference.');
      return result;
    },
    onSuccess: async (data) => {
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, data);
    },
  });
  const theme = policy.allowWorkspace
    ? ((change.isPending ? change.variables : saved.data?.theme) ?? start)
    : start;
  const canSwitch =
    policy.allowWorkspace && !change.isPending && !saved.isPending && !saved.isPaused;
  const alternate = theme === 'accounts' ? 'stores' : 'accounts';
  const switchLabel = 'Switch to ' + names[alternate];
  const switchTheme = () => {
    if (canSwitch) change.mutate(alternate);
  };
  const picker = !policy.allowWorkspace ? null : (
    <label className="rf-theme" title={'Workspace theme · ' + names[theme]}>
      <Palette aria-hidden size={17} />
      <select
        aria-label="Workspace theme"
        aria-busy={change.isPending}
        value={theme}
        disabled={!canSwitch}
        onChange={(e) => change.mutate(e.target.value as Theme)}
      >
        <option value="accounts">{names.accounts}</option>
        <option value="stores">{names.stores}</option>
      </select>
    </label>
  );
  const failed =
    change.isError && change.variables !== saved.data?.theme ? change.variables : undefined;
  const notice =
    policy.allowWorkspace && !change.isPending && (failed || saved.isError || saved.isPaused) ? (
      <div className="rf-theme-notice" role="alert">
        <span>
          {failed ? 'Could not save ' + names[failed] + '.' : 'Could not load your saved theme.'}{' '}
          Using {names[theme]}.
        </span>
        <button
          type="button"
          disabled={saved.isFetching || saved.isPaused}
          onClick={() => (failed ? change.mutate(failed) : void saved.refetch())}
        >
          <RefreshCw size={16} aria-hidden /> {failed ? 'Retry save' : 'Reload theme'}
        </button>
      </div>
    ) : null;
  return { theme, picker, notice, switchTheme, switchLabel, canSwitch };
}
