import { splitSections } from './item-counts.js';
import type { Report } from './summary-document.js';
export function SplitTotals({
  bills,
  money,
}: {
  bills: Report['bills'];
  money: (n: number) => string;
}) {
  const groups = splitSections(bills);
  if (!groups.length) return null;
  return (
    <section aria-label="Split orders by origin">
      <h3>Split orders by origin</h3>
      {groups.map((g) => (
        <div key={g.title}>
          <strong>{g.title}</strong>
          {g.rows.map(({ label, value }, i) => (
            <div
              key={i}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 12,
                paddingBlock: 4,
                fontWeight: i === g.rows.length - 1 ? 700 : 400,
              }}
            >
              <span>{label}</span>
              <span>{money(value)}</span>
            </div>
          ))}
        </div>
      ))}
      <h3>Combined sales</h3>
    </section>
  );
}
