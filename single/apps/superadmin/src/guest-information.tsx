import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  GUEST_CARD_DESIGNS,
  GuestCardSchema,
  guestContactKind,
  guestContactEmphasis,
  type GuestCard,
  type GuestCardPreview,
  type GuestCardSettings,
} from '@hotelqr/contracts';
import { GuestCardPrint, CardProof } from '@hotelqr/guest-card-ui';
import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { ownerApi, ownerBlob } from './api.js';

export function GuestInformationPage({ propertyId }: { propertyId: string }) {
  const [tab, setTab] = useState('edit');
  const base = '/api/v1/admin/properties/' + propertyId + '/guest-information';
  const data = useQuery({
    queryKey: ['guest-card-published', propertyId],
    queryFn: () => ownerApi<GuestCardSettings>(base),
  });
  return (
    <main className="guest-card-ui">
      <h1>Guest information cards</h1>
      <div className="guest-card-tabs">
        <button aria-pressed={tab === 'edit'} onClick={() => setTab('edit')}>
          Manage card
        </button>
        <button aria-pressed={tab === 'print'} onClick={() => setTab('print')}>
          Print published card
        </button>
      </div>
      <div hidden={tab !== 'edit'}>
        {data.data ? (
          <CardEditor propertyId={propertyId} initial={data.data} base={base} />
        ) : data.error ? (
          <p role="alert">
            {data.error.message} <button onClick={() => void data.refetch()}>Retry</button>
          </p>
        ) : (
          <LoadingSkeleton label="Loading guest information…" />
        )}
      </div>
      {tab === 'print' && (
        <GuestCardPrint propertyId={propertyId} request={ownerApi} fetchBlob={ownerBlob} />
      )}
    </main>
  );
}
function RowActions({
  index,
  total,
  name,
  onMove,
  onRemove,
}: {
  index: number;
  total: number;
  name: string;
  onMove: (offset: number) => void;
  onRemove: () => void;
}) {
  return (
    <div className="guest-card-actions">
      <button
        type="button"
        disabled={!index}
        aria-label={'Move ' + name + ' up'}
        onClick={() => onMove(-1)}
      >
        Move up
      </button>
      <button
        type="button"
        disabled={index === total - 1}
        aria-label={'Move ' + name + ' down'}
        onClick={() => onMove(1)}
      >
        Move down
      </button>
      <button type="button" aria-label={'Remove ' + name} onClick={onRemove}>
        Remove
      </button>
    </div>
  );
}
function CardEditor({
  initial,
  propertyId,
  base,
}: {
  initial: GuestCardSettings;
  propertyId: string;
  base: string;
}) {
  const client = useQueryClient();
  const [baseline, setBaseline] = useState(initial),
    [draft, setDraft] = useState(initial.card),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [error, setError] = useState('');
  const [version, setVersion] = useState(initial.card),
    [page, setPage] = useState(1);
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline.card);
  useEffect(() => {
    const timer = setTimeout(() => {
      setVersion(draft);
      setPage(1);
    }, 450);
    return () => clearTimeout(timer);
  }, [draft]);
  useEffect(() => {
    if (!dirty) return;
    const prevent = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', prevent);
    return () => window.removeEventListener('beforeunload', prevent);
  }, [dirty]);
  const valid = GuestCardSchema.safeParse(version).success;
  const preview = useQuery({
    queryKey: ['guest-card-draft', propertyId, version, page],
    enabled: valid,
    queryFn: ({ signal }) =>
      ownerApi<GuestCardPreview>(base + '/preview?page=' + page, {
        method: 'POST',
        signal,
        body: JSON.stringify(version),
      }),
    retry: false,
    gcTime: 1000,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  function change<K extends keyof GuestCard>(key: K, value: GuestCard[K]) {
    setDraft((old) => ({ ...old, [key]: value }));
    setMessage('');
    setError('');
  }
  function rearrange<T>(array: T[], i: number, offset: number) {
    const copy = [...array],
      [item] = copy.splice(i, 1);
    if (offset) copy.splice(i + offset, 0, item!);
    return copy;
  }
  async function save() {
    const parsed = GuestCardSchema.safeParse(draft);
    if (!parsed.success) {
      const issue = parsed.error.issues[0]!;
      setError(issue.path.join(' › ') + ' — ' + issue.message);
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const { revision } = await ownerApi<{ revision: number }>(base, {
        method: 'PUT',
        body: JSON.stringify({ card: parsed.data, expectedRevision: baseline.revision }),
      });
      const saved = { ...baseline, revision, card: parsed.data };
      setBaseline(saved);
      setDraft(parsed.data);
      setMessage('Published. The staff print page now uses this card.');
      client.setQueryData(['guest-card-published', propertyId], saved);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }
  async function reload() {
    if (dirty && !window.confirm('Discard your changes and load the published card?')) return;
    setBusy(true);
    try {
      const saved = await ownerApi<GuestCardSettings>(base);
      setBaseline(saved);
      setDraft(saved.card);
      client.setQueryData(['guest-card-published', propertyId], saved);
      setError('');
      setMessage('Published card loaded.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Reload failed.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="guest-card-columns">
      <form
        aria-label="Guest information editor"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <fieldset
          disabled={busy}
          className="guest-card-edit"
          style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
        >
          <section className="guest-card-panel">
            <h2>Card design</h2>
            <p>{initial.propertyName}</p>
            <label>
              Card title
              <input
                required
                maxLength={64}
                value={draft.title}
                onChange={(e) => change('title', e.target.value)}
              />
            </label>
            <label>
              Print design
              <select
                value={draft.design}
                onChange={(e) => change('design', e.target.value as GuestCard['design'])}
              >
                {Object.entries(GUEST_CARD_DESIGNS).map(([id, [label]]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </section>
          <section className="guest-card-panel">
            <h2>Directory entries</h2>
            <label>
              Directory heading
              <input
                required
                maxLength={50}
                value={draft.directoryHeading}
                onChange={(e) => change('directoryHeading', e.target.value)}
              />
            </label>
            <label>
              Extension column heading
              <input
                required
                maxLength={24}
                value={draft.extensionHeading ?? 'Extension'}
                onChange={(e) => change('extensionHeading', e.target.value)}
              />
            </label>
            {draft.contacts.map((c, i) => (
              <div key={i} className="guest-card-row">
                <div className="guest-card-fields">
                  {(['label', 'number'] as const).map((k) => (
                    <label key={k}>
                      {k === 'label' ? 'Unit or contact' : 'Extension or phone number'}
                      <input
                        required
                        maxLength={k === 'label' ? 64 : 44}
                        value={c[k]}
                        onChange={(e) =>
                          change(
                            'contacts',
                            draft.contacts.map((entry, j) =>
                              i === j ? { ...entry, [k]: e.target.value } : entry,
                            ),
                          )
                        }
                      />
                    </label>
                  ))}
                </div>
                <div className="guest-card-fields">
                  <label>
                    Contact type
                    <select
                      value={guestContactKind(c)}
                      onChange={(e) =>
                        change(
                          'contacts',
                          draft.contacts.map((entry, j) =>
                            j === i
                              ? { ...entry, kind: e.target.value as NonNullable<typeof c.kind> }
                              : entry,
                          ),
                        )
                      }
                    >
                      <option value="extension">Room-phone extension</option>
                      <option value="whatsapp">WhatsApp</option>
                      <option value="phone">Telephone number</option>
                    </select>
                  </label>
                  <label>
                    Print emphasis
                    <select
                      value={guestContactEmphasis(c) ? 'strong' : 'normal'}
                      onChange={(e) =>
                        change(
                          'contacts',
                          draft.contacts.map((entry, j) =>
                            j === i ? { ...entry, emphasized: e.target.value === 'strong' } : entry,
                          ),
                        )
                      }
                    >
                      <option value="normal">Standard</option>
                      <option value="strong">Emphasized</option>
                    </select>
                  </label>
                </div>
                <RowActions
                  index={i}
                  total={draft.contacts.length}
                  name={c.label || 'contact'}
                  onMove={(n) => change('contacts', rearrange(draft.contacts, i, n))}
                  onRemove={() => change('contacts', rearrange(draft.contacts, i, 0))}
                />
              </div>
            ))}
            <button
              type="button"
              disabled={draft.contacts.length >= 40}
              onClick={() => change('contacts', [...draft.contacts, { label: '', number: '' }])}
            >
              Add directory entry
            </button>
          </section>
          <section className="guest-card-panel">
            <h2>House notices and fees</h2>
            <label>
              Notices heading
              <input
                required
                maxLength={50}
                value={draft.noticeHeading}
                onChange={(e) => change('noticeHeading', e.target.value)}
              />
            </label>
            {draft.notices.map((n, i) => {
              const update = (v: typeof n) =>
                change(
                  'notices',
                  draft.notices.map((old, j) => (j === i ? v : old)),
                );
              return (
                <div className="guest-card-row" key={i}>
                  <label>
                    Notice {i + 1}
                    <textarea
                      required
                      maxLength={260}
                      value={n.text}
                      onChange={(e) => update({ ...n, text: e.target.value })}
                    />
                  </label>
                  {n.fee ? (
                    <>
                      <div className="guest-card-fields">
                        <label>
                          Fee amount
                          <input
                            required
                            type="text"
                            inputMode="decimal"
                            maxLength={12}
                            value={n.fee.amount}
                            onChange={(e) =>
                              update({ ...n, fee: { ...n.fee!, amount: e.target.value } })
                            }
                          />
                        </label>
                        <label>
                          Currency code
                          <input
                            required
                            pattern="[A-Z]{3}"
                            maxLength={3}
                            value={n.fee.currency}
                            onChange={(e) =>
                              update({
                                ...n,
                                fee: { ...n.fee!, currency: e.target.value.toUpperCase() },
                              })
                            }
                          />
                        </label>
                      </div>
                      <button type="button" onClick={() => update({ text: n.text })}>
                        Remove fee
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        update({ ...n, fee: { currency: initial.currency, amount: '' } })
                      }
                    >
                      Add fee
                    </button>
                  )}
                  <RowActions
                    index={i}
                    total={draft.notices.length}
                    name={'notice ' + (i + 1)}
                    onMove={(d) => change('notices', rearrange(draft.notices, i, d))}
                    onRemove={() => change('notices', rearrange(draft.notices, i, 0))}
                  />
                </div>
              );
            })}
            <button
              type="button"
              disabled={draft.notices.length >= 20}
              onClick={() => change('notices', [...draft.notices, { text: '' }])}
            >
              Add notice
            </button>
          </section>
          <div className="guest-card-actions">
            <button type="submit" disabled={!dirty}>
              Publish card
            </button>
            <button type="button" onClick={() => void reload()}>
              Reload published version
            </button>
          </div>
        </fieldset>
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
      </form>
      <aside className="guest-card-preview-column">
        <h2>{dirty ? 'Draft preview' : 'Card preview'}</h2>
        <div className="guest-card-preview">
          {!valid ? (
            <p>Complete the fields to preview this card.</p>
          ) : preview.data ? (
            <CardProof proof={preview.data} />
          ) : preview.error ? (
            <p role="alert">{preview.error.message}</p>
          ) : (
            <LoadingSkeleton label="Preparing card preview…" />
          )}
        </div>
        {preview.data && preview.data.pages > 1 && (
          <label>
            Preview page
            <select value={page} onChange={(e) => setPage(Number(e.target.value))}>
              {Array.from({ length: preview.data.pages }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1}
                </option>
              ))}
            </select>
          </label>
        )}
      </aside>
    </div>
  );
}
