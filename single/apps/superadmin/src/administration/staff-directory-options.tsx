import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ownerApi } from '../api.js';
import { AccessPage, AccessState, useAccessMutation, type AccessNavigation } from './access-ui.js';
import { useSettingsGuard } from './settings-studio.js';

type Kind = 'departments' | 'jobTitles';
interface Entry {
  id: string;
  name: string;
  _count: { users: number };
}
type Options = Record<Kind, Entry[]>;
const endpoint = (propertyId: string) =>
  `/api/v1/admin/properties/${propertyId}/staff-directory-options`;
export function useStaffDirectoryOptions(propertyId: string) {
  return useQuery({
    queryKey: ['staff-directory-options', propertyId],
    queryFn: () => ownerApi<Options>(endpoint(propertyId)),
    enabled: Boolean(propertyId),
  });
}

export function StaffClassificationFields({
  options,
  department,
  jobTitle,
}: {
  options?: Options;
  department?: string | null;
  jobTitle?: string | null;
}) {
  return (
    <>
      <label>
        Department
        <select name="department" defaultValue={department ?? ''} disabled={!options}>
          <option value="">Unassigned</option>
          {options?.departments.map((e) => (
            <option key={e.id} value={e.name}>
              {e.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Job title
        <select name="jobTitle" defaultValue={jobTitle ?? ''} disabled={!options}>
          <option value="">Unassigned</option>
          {options?.jobTitles.map((e) => (
            <option key={e.id} value={e.name}>
              {e.name}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

export function StaffDirectoryOptionsPage({
  kind,
  propertyId,
  propertyName,
  navigate,
}: {
  propertyId: string;
  propertyName?: string;
  kind: Kind;
  navigate: AccessNavigation;
}) {
  const options = useStaffDirectoryOptions(propertyId);
  const client = useQueryClient();
  const [search, setSearch] = useState('');
  const [edit, setEdit] = useState<{ id?: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<Entry | null>(null);
  const [message, setMessage] = useState('');
  const label = kind === 'departments' ? 'department' : 'job title';
  const refresh = () =>
    client.invalidateQueries({ queryKey: ['staff-directory-options', propertyId] });
  const save = useAccessMutation(
    async (op: { method: 'POST' | 'PATCH' | 'DELETE'; id?: string; name?: string }) => {
      await ownerApi(endpoint(propertyId) + '/' + kind + (op.id ? '/' + op.id : ''), {
        method: op.method,
        ...(op.name !== undefined ? { body: JSON.stringify({ name: op.name }) } : {}),
      });
      return op.method;
    },
    async (method) => {
      setEdit(null);
      setRemoving(null);
      setSearch('');
      setMessage(method === 'DELETE' ? 'Entry deleted.' : 'Entry saved.');
      await Promise.all([
        refresh(),
        client.invalidateQueries({ queryKey: ['staff-directory-management'] }),
      ]);
    },
  );
  const reset = () => {
    setMessage('');
    save.reset();
    setEdit(null);
    setRemoving(null);
  };
  const title = kind === 'departments' ? 'Departments' : 'Job Titles';
  const rows = options.data?.[kind] ?? [];
  const visible = rows.filter((row) =>
    row.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );
  useSettingsGuard(
    !!edit && edit.name !== (rows.find((row) => row.id === edit.id)?.name ?? ''),
    false,
  );
  return (
    <AccessPage
      title={title}
      section={kind === 'departments' ? 'access/departments' : 'access/job-titles'}
      description={'Manage ' + title.toLowerCase() + ' for staff invitations and profiles.'}
      navigate={navigate}
    >
      <section className="staff-panel employment-directory" aria-label={title + ' directory'}>
        <div className="access-toolbar">
          <div>
            <h2>{propertyName || 'Selected property'}</h2>
            {options.data && (
              <p>
                {rows.length} {rows.length === 1 ? label : title.toLowerCase()}
              </p>
            )}
          </div>
          {options.data && !edit && !removing && (
            <button
              type="button"
              onClick={() => {
                reset();
                setEdit({ name: '' });
              }}
            >
              Add {label}
            </button>
          )}
        </div>
        <AccessState
          loading={options.isLoading}
          error={options.error}
          retry={() => void refresh()}
        />
        {message && <p role="status">{message}</p>}
        {save.error && (
          <p role="alert" className="form-error">
            {save.error.message}{' '}
            <button type="button" onClick={() => void refresh()}>
              Refresh directory
            </button>
          </p>
        )}
        {edit && (
          <form
            className="employment-directory__editor"
            onSubmit={(e) => {
              e.preventDefault();
              void save.run({
                method: edit.id ? 'PATCH' : 'POST',
                id: edit.id,
                name: edit.name.trim(),
              });
            }}
          >
            <label>
              {edit.id ? 'Rename' : 'New'} {label}
              <input
                autoFocus
                required
                maxLength={120}
                value={edit.name}
                disabled={save.isPending}
                onChange={(e) => setEdit({ ...edit, name: e.target.value })}
              />
            </label>
            {edit.id && <p>Renaming updates the label on assigned staff profiles.</p>}
            <div>
              <button disabled={save.isPending || !edit.name.trim()}>Save {label}</button>
              <button
                type="button"
                className="team-secondary"
                disabled={save.isPending}
                onClick={reset}
              >
                Cancel
              </button>
            </div>
          </form>
        )}
        {removing && (
          <div className="employment-directory__editor">
            <p>
              Delete <strong>{removing.name}</strong> from the {label} dropdown?
            </p>
            <div>
              <button
                type="button"
                disabled={save.isPending}
                onClick={() => void save.run({ id: removing.id, method: 'DELETE' })}
              >
                Confirm deletion
              </button>
              <button
                type="button"
                className="team-secondary"
                disabled={save.isPending}
                onClick={reset}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
        {options.data && !edit && !removing && (
          <>
            {rows.length > 0 && (
              <label className="employment-directory__search">
                Search {title.toLowerCase()}
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </label>
            )}
            {!visible.length && (
              <p>{rows.length ? 'No matching ' + title.toLowerCase() + '.' : 'No entries yet.'}</p>
            )}
            <ul>
              {visible.map((row) => (
                <li key={row.id}>
                  <div>
                    <strong>{row.name}</strong>
                    <small>{row._count.users} assigned</small>
                  </div>
                  <div>
                    <button
                      type="button"
                      className="team-secondary"
                      aria-label={`Rename ${row.name}`}
                      onClick={() => {
                        reset();
                        setEdit({ id: row.id, name: row.name });
                      }}
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      className="team-secondary"
                      aria-label={`Delete ${row.name}`}
                      disabled={row._count.users > 0}
                      title={
                        row._count.users ? 'Reassign staff before deleting this entry' : undefined
                      }
                      onClick={() => {
                        reset();
                        setRemoving(row);
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </AccessPage>
  );
}
