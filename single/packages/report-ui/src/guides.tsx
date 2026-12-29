import { useEffect, useState } from 'react';
import './people.css';
import './guides.css';

type Guide = {
  id: string;
  title: string;
  description: string;
  category: string;
  audience: string;
  edition: string;
};
export function GuideLibrary({
  property,
  api,
}: {
  property: string;
  api: <T>(url: string, init?: RequestInit) => Promise<T>;
}) {
  const url = '/api/v1/staff/hotel-controls/' + property + '/guides';
  const [list, set] = useState<Guide[]>(),
    [q, search] = useState(''),
    [error, fail] = useState(''),
    [pending, wait] = useState(''),
    [reload, retry] = useState(0);
  useEffect(() => {
    let live = true;
    set(undefined);
    fail('');
    api<Guide[]>(url, { cache: 'no-store' })
      .then((x) => {
        if (live) set(x);
      })
      .catch(() => {
        if (live) fail('Could not load guides. Check your connection and sign-in.');
      });
    return () => {
      live = false;
    };
  }, [url, api, reload]);
  async function download(item: Guide) {
    wait(item.id);
    fail('');
    try {
      const data = await api<{ content: string }>(url + '/' + item.id, { cache: 'no-store' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(
        new Blob([Uint8Array.from(atob(data.content), (c) => c.charCodeAt(0))], {
          type: 'application/pdf',
        }),
      );
      a.download = 'LadyLynx-POS-' + item.id + '-' + item.edition + '.pdf';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    } catch {
      fail('Could not download this guide. Refresh to check your access.');
    } finally {
      wait('');
    }
  }
  const results = list?.filter((g) =>
    [g.title, g.description, g.audience, g.category]
      .join(' ')
      .toLowerCase()
      .includes(q.toLowerCase().trim()),
  );
  return (
    <main className="pp-module guide-library">
      <header>
        <small>LadyLynx POS / LEARNING</small>
        <h1>Guide library</h1>
        <p>Illustrated instructions for your role at this hotel.</p>
        <input
          type="search"
          value={q}
          onChange={(e) => search(e.target.value)}
          aria-label="Search guides"
          placeholder="Find a feature, task or role"
        />
      </header>
      {error && (
        <div role="alert">
          {error} <button onClick={() => retry(reload + 1)}>Refresh</button>
        </div>
      )}
      {!error && !results && <p role="status">Loading guides…</p>}
      {results?.length === 0 && (
        <p role="status">
          {q ? 'No matches. Try a different search.' : 'No guides are available for this role yet.'}
        </p>
      )}
      <div className="guide-list">
        {results?.map((g) => (
          <article key={g.id}>
            <small>
              {g.category} · {g.edition}
            </small>
            <h2>{g.title}</h2>
            <p>{g.description}</p>
            <p>
              <strong>For </strong>
              {g.audience}
            </p>
            <button
              className="pp-primary"
              aria-label={'Download ' + g.title + ' PDF'}
              disabled={!!pending}
              onClick={() => download(g)}
            >
              {pending === g.id ? 'Preparing…' : '↓  Download PDF'}
            </button>
          </article>
        ))}
      </div>
    </main>
  );
}
