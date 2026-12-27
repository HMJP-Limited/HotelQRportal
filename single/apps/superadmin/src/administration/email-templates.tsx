import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Mail } from 'lucide-react';
import { ownerApi } from '../api.js';
import {
  NotificationError,
  NotificationLoading,
  NotificationNotice,
  NotificationPanel,
  NotificationStatus,
} from './notification-layout.js';
import './email-templates.css';

type TemplateSettings = {
  design: string;
  revision: number;
  approvedWelcomeVersion: number;
  welcomeVersion: number;
  designs: {
    id: string;
    name: string;
    description: string;
    accent: string;
    background: string;
  }[];
};
type Preview = { subject: string; html: string };

export function EmailTemplates({ propertyId }: { propertyId: string }) {
  const path = `/api/v1/reports/properties/${propertyId}/email-template`;
  const key = ['email-template', propertyId];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => ownerApi<TemplateSettings>(path, { signal }),
  });
  return (
    <NotificationPanel
      id="email-templates"
      title="Email designs"
      description="Choose the design used across all email notifications for this property."
      icon={Mail}
      aside={
        query.data && (
          <NotificationStatus ready={Boolean(query.data.approvedWelcomeVersion)}>
            {query.data.approvedWelcomeVersion ? 'Welcome email enabled' : 'Welcome draft'}
          </NotificationStatus>
        )
      }
    >
      <NotificationError error={query.error} />
      {query.isPending && <NotificationLoading label="Loading email designs…" />}
      {query.isError && (
        <button type="button" onClick={() => void query.refetch()}>
          Reload designs
        </button>
      )}
      {query.data && (
        <TemplateEditor
          key={`${propertyId}:${query.data.revision}:${query.data.welcomeVersion}`}
          path={path}
          settings={query.data}
          queryKey={key}
        />
      )}
    </NotificationPanel>
  );
}

function TemplateEditor({
  path,
  settings,
  queryKey,
}: {
  path: string;
  settings: TemplateSettings;
  queryKey: string[];
}) {
  const client = useQueryClient();
  const [design, setDesign] = useState(settings.design);
  const [welcome, setWelcome] = useState(Boolean(settings.approvedWelcomeVersion));
  const [sample, setSample] = useState<'welcome' | 'badge'>('welcome');
  const preview = useQuery({
    queryKey: [...queryKey, 'preview', design, sample, settings.welcomeVersion],
    queryFn: ({ signal }) =>
      ownerApi<Preview>(`${path}/preview?${new URLSearchParams({ design, sample })}`, { signal }),
  });
  const save = useMutation({
    mutationFn: () =>
      ownerApi<TemplateSettings>(path, {
        method: 'PUT',
        body: JSON.stringify({
          design,
          approvedWelcomeVersion: welcome ? settings.welcomeVersion : 0,
          revision: settings.revision,
        }),
      }),
    onSuccess: (next) => client.setQueryData(queryKey, next),
  });
  const changed =
    design !== settings.design || welcome !== Boolean(settings.approvedWelcomeVersion);
  return (
    <div className="email-design-editor">
      <fieldset disabled={save.isPending} className="email-design-options">
        <legend>Available designs</legend>
        {settings.designs.map((option) => (
          <label
            key={option.id}
            className="email-design-option"
            style={{ borderTopColor: option.accent }}
          >
            <input
              type="radio"
              name="email-design"
              value={option.id}
              checked={design === option.id}
              onChange={() => setDesign(option.id)}
            />
            <span>
              <strong>{option.name}</strong>
              <span>{option.description}</span>
              {settings.design === option.id && (
                <span className="email-design-active">
                  <Check size={14} aria-hidden="true" /> Active
                </span>
              )}
            </span>
          </label>
        ))}
      </fieldset>
      <section className="email-design-preview">
        <label htmlFor="email-preview-sample">Preview message</label>
        <select
          id="email-preview-sample"
          value={sample}
          onChange={(event) => setSample(event.target.value === 'badge' ? 'badge' : 'welcome')}
        >
          <option value="welcome">Staff welcome</option>
          <option value="badge">Staff badge issued</option>
        </select>
        <NotificationError error={preview.error} />
        {preview.isError && (
          <button type="button" onClick={() => void preview.refetch()}>
            Reload preview
          </button>
        )}
        {preview.isPending && <NotificationLoading label="Loading email preview…" />}
        {preview.data && (
          <>
            <p>
              <strong>Subject</strong> {preview.data.subject}
            </p>
            <iframe sandbox="" title="Email design preview" srcDoc={preview.data.html} />
          </>
        )}
      </section>
      <label className="ntf-check">
        <input
          type="checkbox"
          checked={welcome}
          disabled={save.isPending}
          onChange={(event) => setWelcome(event.target.checked)}
        />
        Approve and enable the staff welcome email
      </label>
      <p className="ntf-helper">
        The welcome email goes to new staff after they accept an invitation. Staff badge emails are
        sent separately when a card is issued or replaced.
      </p>
      <div className="ntf-actions">
        <button
          className="ntf-primary"
          type="button"
          disabled={!changed || save.isPending}
          onClick={() => save.mutate()}
        >
          {save.isPending ? 'Saving…' : 'Save email design settings'}
        </button>
        {save.isError && (
          <button type="button" onClick={() => void client.invalidateQueries({ queryKey })}>
            Reload saved settings
          </button>
        )}
      </div>
      <NotificationError error={save.error} />
      {!changed && settings.revision > 0 && (
        <NotificationNotice>Email design settings saved.</NotificationNotice>
      )}
    </div>
  );
}
