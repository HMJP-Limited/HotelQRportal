import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  GUEST_CARD_DESIGNS,
  GuestCardSchema,
  GUEST_HEADING_FONTS,
  GUEST_HEADING_SIZES,
  defaultGuestHeading,
  type GuestHeading,
  type GuestHeadingStyle,
  guestContactKind,
  guestWhatsAppUrl,
  WHATSAPP_NOTICE_DESIGNS,
  type WhatsAppNoticeDesign,
  guestContactEmphasis,
  type GuestCard,
  type GuestCardPreview,
  type GuestCardSettings,
} from '@hotelqr/contracts';
import { GuestCardPrint, CardProof } from '@hotelqr/guest-card-ui';
import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { MessageCircle, BookOpen, Check, Expand, FileText, Palette, Printer } from 'lucide-react';
import { AdminDialog } from './administration/dialog.js';
import { StudioPage, useSettingsGuard } from './administration/settings-studio.js';
import './administration/guest-card-studio.css';
import { ownerApi, ownerBlob } from './api.js';

export function GuestInformationPage({ propertyId }: { propertyId: string }) {
  const [tab, setTab] = useState('edit');
  const base = '/api/v1/admin/properties/' + propertyId + '/guest-information';
  const data = useQuery({
    queryKey: ['guest-card-published', propertyId],
    queryFn: () => ownerApi<GuestCardSettings>(base),
  });
  return (
    <StudioPage
      className="guest-card-ui guest-card-studio"
      title="Guest information cards"
      eyebrow="Guest stationery"
      description="Manage the room directory and house notices, then publish the card for staff to print."
    >
      {data.data && (
        <section className="guest-card-overview" aria-label="Published card">
          <div className="guest-card-identity">
            <BookOpen aria-hidden="true" />
            <div>
              <small>{data.data.propertyName}</small>
              <h2>{GUEST_CARD_DESIGNS[data.data.card.design][0]}</h2>
              <span>
                {data.data.card.contacts.length || data.data.card.notices.length
                  ? 'Published design'
                  : 'Default design'}
              </span>
            </div>
          </div>
          <dl>
            <div>
              <dt>Directory entries</dt>
              <dd>{data.data.card.contacts.length}</dd>
            </div>
            <div>
              <dt>House notices</dt>
              <dd>{data.data.card.notices.length}</dd>
            </div>
          </dl>
        </section>
      )}
      <div className="guest-card-tabs">
        <button aria-pressed={tab === 'edit'} onClick={() => setTab('edit')}>
          <BookOpen aria-hidden="true" /> Edit card content
        </button>
        <button aria-pressed={tab === 'print'} onClick={() => setTab('print')}>
          <Printer aria-hidden="true" /> Print published card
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
    </StudioPage>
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
function HeadingControls({
  typography,
  onChange,
}: {
  typography: GuestCard['typography'];
  onChange: (value: GuestCard['typography']) => void;
}) {
  const [key, setKey] = useState<GuestHeading>('title');
  const current = typography?.[key] ?? defaultGuestHeading(key);
  const sizes = GUEST_HEADING_SIZES[key];
  function update(patch: Partial<GuestHeadingStyle>) {
    onChange({ ...typography, [key]: { ...current, ...patch } });
  }
  function reset() {
    const next = { ...typography };
    delete next[key];
    onChange(Object.keys(next).length ? next : undefined);
  }
  return (
    <fieldset className="guest-card-design-library guest-heading-controls">
      <legend>Heading typography</legend>
      <div className="guest-card-fields">
        <label>
          Heading to edit
          <select value={key} onChange={(e) => setKey(e.target.value as GuestHeading)}>
            <option value="title">Card title</option>
            <option value="directory">Directory heading</option>
            <option value="notices">Notices heading</option>
          </select>
        </label>
        <label>
          Heading font
          <select
            value={current.family}
            onChange={(e) => update({ family: e.target.value as GuestHeadingStyle['family'] })}
          >
            {Object.entries(GUEST_HEADING_FONTS).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Heading size (A5 points)
          <select value={current.size} onChange={(e) => update({ size: Number(e.target.value) })}>
            {Array.from({ length: sizes.max - sizes.min + 1 }, (_, i) => sizes.min + i).map(
              (size) => (
                <option key={size} value={size}>
                  {size} pt
                </option>
              ),
            )}
          </select>
        </label>
        <label>
          Heading weight
          <select
            value={current.weight}
            onChange={(e) =>
              update({ weight: Number(e.target.value) as GuestHeadingStyle['weight'] })
            }
          >
            <option value={400}>Regular</option>
            <option value={500}>Medium</option>
            <option value={700}>Bold</option>
          </select>
        </label>
      </div>
      <button type="button" disabled={!typography?.[key]} onClick={reset}>
        Restore heading default
      </button>
    </fieldset>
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
  useSettingsGuard(dirty, busy);
  const [section, setSection] = useState<'design' | 'directory' | 'notices' | 'whatsapp'>(
    'directory',
  );
  const [enlarged, setEnlarged] = useState(false);
  const whatsapp = draft.whatsappNotice ?? { design: 'stripe', showQr: false };
  const chatContacts = draft.contacts.filter((c) => guestContactKind(c) === 'whatsapp');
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
      const field = issue.path[0];
      setSection(
        field === 'contacts' || field === 'directoryHeading' || field === 'extensionHeading'
          ? 'directory'
          : field === 'notices' || field === 'noticeHeading'
            ? 'notices'
            : 'design',
      );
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
          <div className="guest-card-editor-nav" role="group" aria-label="Card editor sections">
            <button
              type="button"
              aria-pressed={section === 'directory'}
              onClick={() => setSection('directory')}
            >
              <BookOpen />
              Edit directory
            </button>
            <button
              type="button"
              aria-pressed={section === 'whatsapp'}
              onClick={() => setSection('whatsapp')}
            >
              <MessageCircle aria-hidden="true" /> WhatsApp notice
            </button>
            <button
              type="button"
              aria-pressed={section === 'notices'}
              onClick={() => setSection('notices')}
            >
              <FileText />
              Edit notices &amp; fees
            </button>
            <button
              type="button"
              aria-pressed={section === 'design'}
              onClick={() => setSection('design')}
            >
              <Palette />
              Card design
            </button>
            <button
              type="button"
              className="guest-card-mobile-proof"
              disabled={!preview.data || !valid}
              onClick={() => setEnlarged(true)}
            >
              <Expand />
              Preview
            </button>
          </div>
          {section === 'whatsapp' && (
            <section className="guest-card-panel">
              <h2>WhatsApp notice</h2>
              <label>
                Notice design
                <select
                  value={whatsapp.design}
                  onChange={(e) =>
                    change('whatsappNotice', {
                      ...whatsapp,
                      design: e.target.value as WhatsAppNoticeDesign,
                    })
                  }
                >
                  {Object.entries(WHATSAPP_NOTICE_DESIGNS).map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="guest-whatsapp-toggle">
                <input
                  type="checkbox"
                  checked={whatsapp.showQr}
                  onChange={(e) =>
                    change('whatsappNotice', { ...whatsapp, showQr: e.target.checked })
                  }
                />
                Show a scan-to-chat QR code beside each WhatsApp number
              </label>
              {chatContacts.length ? (
                <ul className="guest-whatsapp-contacts">
                  {chatContacts.map((c, i) => (
                    <li key={i}>
                      <strong>{c.label}</strong>
                      <span>{c.number}</span>
                      {whatsapp.showQr && !guestWhatsAppUrl(c.number) && (
                        <small role="alert">
                          Add the country code to this number in Edit directory, for example +234
                          followed by the number.
                        </small>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>
                  Add a directory entry with the WhatsApp contact type to see the notice on your
                  card.
                </p>
              )}
              <button type="button" onClick={() => setSection('directory')}>
                Edit directory contacts
              </button>
            </section>
          )}
          {section === 'design' && (
            <section className="guest-card-panel">
              <h2>Card design</h2>
              <label>
                Card title
                <input
                  required
                  maxLength={64}
                  value={draft.title}
                  onChange={(e) => change('title', e.target.value)}
                />
              </label>
              <HeadingControls
                typography={draft.typography}
                onChange={(value) => change('typography', value)}
              />
              <fieldset className="guest-card-design-library">
                <legend>Print design</legend>
                <div className="guest-card-design-grid">
                  {Object.entries(GUEST_CARD_DESIGNS).map(([id, [label, ink, accent]]) => (
                    <label key={id} className="guest-card-choice">
                      <input
                        type="radio"
                        name="guest-design"
                        value={id}
                        checked={draft.design === id}
                        onChange={() => change('design', id as GuestCard['design'])}
                      />
                      <span
                        className="guest-card-swatch"
                        aria-hidden="true"
                        style={{ backgroundColor: ink, borderColor: accent }}
                      >
                        <i style={{ borderColor: accent }} />
                      </span>
                      <span>{label}</span>
                      {draft.design === id && <Check size={16} aria-hidden="true" />}
                    </label>
                  ))}
                </div>
              </fieldset>
            </section>
          )}
          {section === 'directory' && (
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
                              j === i
                                ? { ...entry, emphasized: e.target.value === 'strong' }
                                : entry,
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
          )}
          {section === 'notices' && (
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
          )}
          <div className="guest-card-actions guest-card-save">
            <strong>{dirty ? 'Unpublished changes' : 'No pending changes'}</strong>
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
        <header className="guest-card-proof-heading">
          <div>
            <small>{GUEST_CARD_DESIGNS[draft.design][0]}</small>
            <h2>{dirty ? 'Draft preview' : 'Card preview'}</h2>
          </div>
          <button
            type="button"
            disabled={!preview.data || !valid}
            onClick={() => setEnlarged(true)}
          >
            <Expand size={16} /> Enlarge
          </button>
        </header>
        {enlarged && preview.data && (
          <AdminDialog title="Card preview" close={() => setEnlarged(false)}>
            <div className="guest-card-preview guest-card-enlarged">
              <CardProof proof={preview.data} />
            </div>
          </AdminDialog>
        )}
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
