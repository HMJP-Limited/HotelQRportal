import { useState } from 'react';
export function ReceiptImport({ bank }: { bank: boolean }) {
  const [message, set] = useState('');
  return (
    <aside>
      <label>
        {bank ? 'Load a bank statement' : 'Load a portal acknowledgement'}
        <input
          type="file"
          accept=".csv,.tsv,.txt"
          onChange={async (e) => {
            const file = e.currentTarget.files?.[0],
              form = e.currentTarget.form;
            if (!file || !form) return;
            try {
              if (file.size > 48000) throw Error('Use a smaller export');
              const text = (await file.text()).trim();
              if (!text || text.length > 12000 || text.includes('\0'))
                throw Error('Check file length and encoding');
              const lines = text.split(/\r?\n/);
              const fields: Record<string, string> = {};
              if (bank) fields.providerLines = text;
              else {
                const keys = ['calendar', 'channelName', 'response', 'day', 'reference'];
                if (lines.length !== 2 || lines[0] !== keys.join(','))
                  throw Error('Expected the header below and exactly one receipt');
                const cells = lines[1]!.split(',').map((v) => v.trim());
                if (cells.length !== 5 || !cells.every((v) => v && v.length <= 180))
                  throw Error('Check the five receipt fields');
                keys.forEach((k, i) => (fields[k] = cells[i]!));
              }
              const edits = Object.entries(fields).map(([k, value]) => {
                const control = form.elements.namedItem(k);
                if (!(
                  control instanceof HTMLInputElement ||
                  control instanceof HTMLTextAreaElement ||
                  control instanceof HTMLSelectElement
                ))
                  throw Error('Missing field ' + k);
                if (
                  control instanceof HTMLSelectElement &&
                  !Array.from(control.options).some((o) => o.value === value)
                )
                  throw Error('Unavailable ' + k);
                if (k === 'day' && !/^\d{4}-\d{2}-\d{2}$/.test(value))
                  throw Error('Use YYYY-MM-DD');
                return () => (control.value = value);
              });
              edits.forEach((edit) => edit());
              set('Loaded for review. Verify the fields before submitting.');
            } catch (error) {
              set((error as Error).message + ' · Previous entries retained.');
            }
          }}
        />
      </label>
      {!bank && (
        <small>
          CSV header · calendar,channelName,response,day,reference
          <br />
          Use the calendar ID and one response per file. Submitted, Accepted or Rejected.
        </small>
      )}
      <output role="status">{message}</output>
    </aside>
  );
}
