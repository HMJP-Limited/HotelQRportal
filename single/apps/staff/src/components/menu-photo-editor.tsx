import { useState, type FormEvent } from 'react';

export function MenuPhotoEditor({
  item,
  request,
  onSaved,
  disabled = false,
}: {
  item: { id: string; name: string; imageUrl?: string | null };
  request: <T>(path: string, init?: RequestInit) => Promise<T>;
  onSaved: () => Promise<unknown>;
  disabled?: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const photo = String(new FormData(event.currentTarget).get('photoUrl') ?? '').trim();
    setPending(true);
    setError('');
    setNotice('');
    try {
      await request(`/api/v1/admin/menu-items/${item.id}`, {
        method: 'PUT',
        body: JSON.stringify({ imageUrl: photo || null }),
      });
      await onSaved();
      setNotice('Photo saved.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The photo could not be saved.');
    } finally {
      setPending(false);
    }
  }
  return (
    <form className="menu-photo-editor" onSubmit={save}>
      {item.imageUrl ? (
        <img src={item.imageUrl} alt="" width="64" height="64" />
      ) : (
        <span className="form-guidance">No photo configured</span>
      )}
      <label>
        <span className="sr-only">Photo URL for {item.name}</span>
        <input
          name="photoUrl"
          type="url"
          aria-label={`Photo URL for ${item.name}`}
          defaultValue={item.imageUrl ?? ''}
          disabled={disabled || pending}
          placeholder="https://…"
        />
      </label>
      <button disabled={disabled || pending}>{pending ? 'Saving photo…' : 'Save photo'}</button>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <span className="form-guidance" role="status">
          {notice}
        </span>
      ) : null}
    </form>
  );
}
