import { useEffect, useState } from 'react';
import './people.css';
import './guides.css';

type Section = {
  drill?: { question: string; answers: string[]; correct: number };
  tag?: string;
  title: string;
  lead: string;
  shot: string;
  steps: string[];
  caption?: string;
  note?: string;
  example?: string;
};
type Guide = {
  id: string;
  title: string;
  description: string;
  category: string;
  audience: string;
  edition: string;
  steps?: string;
  required?: boolean;
  deadline?: string;
  acknowledged?: boolean;
  assessment?: string[];
  video?: string;
};
function Practice({ drill }: { drill: NonNullable<Section['drill']> }) {
  const [choice, set] = useState<number>();
  return (
    <div style={{ background: '#edf6fa', padding: 22, borderRadius: 12, color: '#143449' }}>
      <small>KNOWLEDGE CHECK / PRACTICE ONLY</small>
      <h3>{drill.question}</h3>
      {drill.answers.map((s, i) => (
        <button
          style={{
            display: 'block',
            margin: '8px 0',
            width: '100%',
            textAlign: 'left',
            background: i === choice ? '#184769' : 'white',
            color: i === choice ? 'white' : '#143449',
          }}
          key={s}
          onClick={() => set(i)}
        >
          {s}
        </button>
      ))}
      <p role="status">
        {choice === undefined
          ? 'Select one answer.'
          : choice === drill.correct
            ? 'Correct. Discuss this check with your supervisor.'
            : 'Review the steps above and try again.'}
      </p>
    </div>
  );
}
export function GuideLibrary({
  property,
  topic,
  api,
}: {
  property: string;
  topic?: string;
  api: <T>(url: string, init?: RequestInit) => Promise<T>;
}) {
  const url = '/api/v1/staff/hotel-controls/' + property + '/guides';
  const [answers, choose] = useState<Record<string, number>>({});
  const [list, set] = useState<Guide[]>(),
    [q, search] = useState(topic ?? ''),
    [viewer, view] = useState<{ title: string; sections: Section[]; id: string }>(),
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
  async function acknowledge(item: Guide) {
    wait(item.id);
    fail('');
    try {
      await api(url + '/' + item.id + '/acknowledge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answer: answers[item.id] }),
      });
      retry((n) => n + 1);
    } catch {
      fail(
        item.assessment
          ? 'Check your answer and review the current edition before retrying.'
          : 'Could not record acknowledgement. Check the current edition.',
      );
    } finally {
      wait('');
    }
  }
  async function download(item: Guide, open = false) {
    wait(item.id);
    fail('');
    try {
      if (open) {
        const { sections } = await api<{ sections: Section[] }>(
          url + '/' + item.id + '?view=reader',
          { cache: 'no-store' },
        );
        view({ title: item.title, id: item.id, sections });
        return;
      }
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
    [g.title, g.description, g.audience, g.category, g.steps, g.edition]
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
      {viewer && results?.some((g) => g.id === viewer.id) && (
        <dialog
          className="guide-view"
          ref={(node) => {
            if (node && !node.open) node.showModal();
          }}
          onClose={() => view(undefined)}
        >
          <button onClick={() => view(undefined)}>Close preview</button>
          <h2>{viewer.title}</h2>
          {viewer.sections.map((s, i) => (
            <section key={i}>
              <small>{s.tag}</small>
              <h3>{s.title}</h3>
              <p>{s.lead}</p>
              {s.shot && (
                <img
                  src={s.shot}
                  loading="lazy"
                  alt={s.caption ?? s.title}
                  style={{ maxWidth: '100%' }}
                />
              )}
              <ol>
                {s.steps.map((line, n) => (
                  <li key={n}>{line}</li>
                ))}
              </ol>
              {s.example && <pre style={{ whiteSpace: 'pre-wrap' }}>{s.example}</pre>}
              <p>{s.note}</p>
              {s.drill && <Practice key={viewer.id + i} drill={s.drill} />}
            </section>
          ))}
        </dialog>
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
            {g.steps && (
              <details>
                <summary>Instructions</summary>
                <p style={{ whiteSpace: 'pre-line' }}>{g.steps}</p>
              </details>
            )}
            {g.video && g.video !== 'None' && (
              <a href={g.video} target="_blank" rel="noreferrer">
                Training video ↗
              </a>
            )}
            {g.assessment && !g.acknowledged && (
              <fieldset>
                <legend>{g.assessment[0]}</legend>
                {g.assessment.slice(1).map((answer, i) => (
                  <label key={i}>
                    <input
                      type="radio"
                      name={g.id}
                      checked={answers[g.id] === i}
                      onChange={() => choose({ ...answers, [g.id]: i })}
                    />
                    {answer}
                  </label>
                ))}
              </fieldset>
            )}
            {g.required && <strong>Required by {g.deadline}</strong>}
            <div className="pp-actions">
              <button disabled={!!pending} onClick={() => download(g, true)}>
                Preview
              </button>
              <button
                disabled={
                  !!pending || g.acknowledged || (!!g.assessment && answers[g.id] === undefined)
                }
                onClick={() => acknowledge(g)}
              >
                {g.acknowledged
                  ? 'Acknowledged'
                  : g.assessment
                    ? 'Submit and acknowledge'
                    : 'I have read this edition'}
              </button>
            </div>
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
