import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Palette } from 'lucide-react';
import { api } from '../lib/api.js';

type Theme = 'accounts' | 'stores';
type Preference = { theme: Theme | null };
const url = '/api/v1/staff/workspace-theme';

export function useWorkspaceTheme(userId: string, fallback: Theme) {
  const client = useQueryClient();
  const queryKey = ['workspace-theme', userId];
  const saved = useQuery({
    queryKey,
    queryFn: () => api<Preference>(url),
    staleTime: 30_000,
    retry: 1,
  });
  const change = useMutation({
    mutationFn: (theme: Theme) =>
      api<Preference>(url, { method: 'PATCH', body: JSON.stringify({ theme }) }),
    onSuccess: async (data) => {
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, data);
    },
  });
  const theme = (change.isPending ? change.variables : saved.data?.theme) ?? fallback;
  const picker = (
    <label className="rf-theme" title="Workspace theme">
      <Palette aria-hidden size={17} />
      <select
        aria-label="Workspace theme"
        value={theme}
        disabled={change.isPending || saved.isPending}
        onChange={(e) => change.mutate(e.target.value as Theme)}
      >
        <option value="accounts">Accounts blue</option>
        <option value="stores">Stores teal</option>
      </select>
      {change.isError && <span role="alert">Could not save theme. Try again.</span>}
    </label>
  );
  return { theme, picker };
}
