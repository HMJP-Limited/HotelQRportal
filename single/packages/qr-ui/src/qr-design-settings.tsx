import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getQrArtworkSize,
  QR_CARD_DESIGNS,
  QrDesignPreviewSchema,
  QrDesignSettingsSchema,
} from '@hotelqr/contracts';
import type { QrCardDesign } from '@hotelqr/contracts';
import './qr-design-settings.css';

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
export function QrDesignSettings({
  propertyId,
  request,
}: {
  propertyId: string;
  request: Request;
}) {
  return <Settings key={propertyId} propertyId={propertyId} request={request} />;
}
function Settings({ propertyId, request }: { propertyId: string; request: Request }) {
  const client = useQueryClient();
  const key = ['qr-design', propertyId];
  const [draft, setDraft] = useState<QrCardDesign | null>(null);
  const [type, setType] = useState('room');
  const [notice, setNotice] = useState('');
  const settings = useQuery({
    queryKey: key,
    enabled: !!propertyId,
    queryFn: async ({ signal }) =>
      QrDesignSettingsSchema.parse(
        await request(`/api/v1/admin/properties/${propertyId}/qr-design`, { signal }),
      ),
  });
  const selected = draft ?? settings.data?.activeDesign ?? 'signature_evergreen';
  const preview = useQuery({
    queryKey: ['qr-design-preview', propertyId, selected, type],
    enabled: !!settings.data,
    queryFn: async ({ signal }) =>
      QrDesignPreviewSchema.parse(
        await request(
          `/api/v1/admin/properties/${propertyId}/qr-design/preview?design=${selected}&type=${type}`,
          { signal },
        ),
      ),
    staleTime: 60_000,
  });
  const save = useMutation({
    mutationFn: async () =>
      QrDesignSettingsSchema.parse(
        await request(`/api/v1/admin/properties/${propertyId}/qr-design`, {
          method: 'POST',
          body: JSON.stringify({ design: selected, expectedRevision: settings.data!.revision }),
        }),
      ),
    onSuccess: async (data) => {
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, data);
      setDraft(null);
      setNotice('Active QR design saved. New image and PDF downloads use this design.');
    },
    onError: () => {
      void settings.refetch();
    },
  });
  return (
    <section className="qr-design-panel" aria-labelledby={`qr-design-${propertyId}`}>
      <header>
        <h2 id={`qr-design-${propertyId}`}>QR display design</h2>
        <p>
          Choose from all {QR_CARD_DESIGNS.length} designs for this property’s cards. Signature
          Evergreen is the default. Printed links stay valid when the design changes.
        </p>
      </header>
      {settings.isPending && <p role="status">Loading QR design…</p>}
      {settings.isError && (
        <div role="alert">
          <p>{settings.error.message}</p>
          <button type="button" onClick={() => void settings.refetch()}>
            Retry design settings
          </button>
        </div>
      )}
      {settings.data && (
        <div className="qr-design-layout">
          <div>
            <fieldset disabled={save.isPending}>
              <legend>Card design</legend>
              {QR_CARD_DESIGNS.map((design, index) => (
                <label className="qr-design-choice" key={design.id}>
                  <input
                    type="radio"
                    name={`qr-design-${propertyId}`}
                    value={design.id}
                    checked={selected === design.id}
                    onChange={() => {
                      setDraft(design.id);
                      setNotice('');
                      save.reset();
                    }}
                  />
                  <span
                    className="qr-design-swatch"
                    style={{ backgroundColor: design.colour }}
                    aria-hidden="true"
                  />
                  <span>
                    <strong>
                      {index + 1}. {design.name}
                    </strong>
                    <small>{design.description}</small>
                    {settings.data.activeDesign === design.id && <em>Active</em>}
                  </span>
                </label>
              ))}
            </fieldset>
            <button
              type="button"
              disabled={save.isPending || selected === settings.data.activeDesign}
              onClick={() => {
                setNotice('');
                save.mutate();
              }}
            >
              {save.isPending ? 'Saving design…' : 'Use selected design'}
            </button>
            {save.isError && <p role="alert">{save.error.message}</p>}
            {notice && <p role="status">{notice}</p>}
          </div>
          <figure className="qr-design-preview">
            <label>
              Preview destination
              <select value={type} onChange={(event) => setType(event.target.value)}>
                <option value="room">Room</option>
                <option value="table">Table</option>
              </select>
            </label>
            {preview.isPending && <p role="status">Preparing preview…</p>}
            {preview.isError && (
              <div role="alert">
                <p>Preview could not be loaded.</p>
                <button type="button" onClick={() => void preview.refetch()}>
                  Retry preview
                </button>
              </div>
            )}
            {preview.data && (
              <img
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(preview.data.svg)}`}
                width="420"
                height={getQrArtworkSize(selected).height}
                alt={`${QR_CARD_DESIGNS.find((d) => d.id === selected)?.name} ${type} card preview`}
              />
            )}
            <figcaption>
              Sample location. Downloads contain each location’s own QR. Each PDF page contains one
              full-page QR design.
            </figcaption>
          </figure>
        </div>
      )}
    </section>
  );
}
