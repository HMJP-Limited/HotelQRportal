import { useState } from 'react';
type Source = {
  id: string;
  legacy: string | null;
  number: string;
  oldType?: string | null;
  oldCapacity?: string | null;
  capacity: number | null;
  category: string | null;
  floor: string | null;
  wing: string | null;
  section: string | null;
  retired: boolean;
  promised: boolean;
  occupied: boolean;
};
type Group = { code: string; capacity: number };
type Choice = { category: string; capacity: string };
export function proposals(rooms: Source[], groups: Group[], draft: Record<string, Choice>) {
  return rooms
    .filter((r) => !r.legacy && !r.retired)
    .map((r) => {
      const category = draft[r.id]?.category ?? r.category ?? r.oldType ?? '';
      const group = groups.find((x) => x.code === category);
      const capacity = draft[r.id]?.capacity ?? String(r.capacity ?? r.oldCapacity ?? '');
      const reason =
        rooms.filter((x) => x.number.trim().toUpperCase() === r.number.trim().toUpperCase())
          .length !== 1
          ? 'Duplicate room'
          : rooms.some((x) => x.legacy === r.id)
            ? 'Legacy ID in use'
            : !group
              ? 'Choose category'
              : !Number.isInteger(+capacity) || +capacity < 1 || +capacity > group.capacity
                ? 'Check capacity'
                : (r.occupied || r.promised) &&
                    (category !== r.oldType || +capacity !== Number(r.oldCapacity))
                  ? 'Check existing stay'
                  : 'Ready';
      return { r, category, capacity, reason };
    });
}
export function RoomMigration({
  rooms,
  groups,
  stage,
}: {
  rooms: Source[];
  groups: Group[];
  stage: (s: string) => void;
}) {
  const [edits, set] = useState<Record<string, Choice>>({});
  const rows = proposals(rooms, groups, edits),
    ready = rows.filter((r) => r.reason === 'Ready');
  if (!rows.length) return null;
  return (
    <details>
      <summary>
        Map existing rooms · {ready.length} of {rows.length} ready
      </summary>
      <p>
        Keep the existing room number and QR identity. Check the category and guest limit against
        the register. Create missing categories first. Only ready rows enter the preview below.
      </p>
      <div style={{ maxHeight: 430, overflow: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>Room</th>
              <th>Existing type / capacity</th>
              <th>Proposed category</th>
              <th>Capacity</th>
              <th>Check</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ r, category, capacity, reason }) => (
              <tr key={r.id}>
                <td>{r.number}</td>
                <td>
                  {r.oldType || '—'} / {r.oldCapacity || '—'}
                </td>
                <td>
                  <select
                    aria-label={'Category for ' + r.number}
                    value={category}
                    onChange={(e) =>
                      set({ ...edits, [r.id]: { category: e.target.value, capacity } })
                    }
                  >
                    <option value="">Select</option>
                    {groups.map((g) => (
                      <option key={g.code}>{g.code}</option>
                    ))}
                  </select>
                </td>
                <td>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    aria-label={'Capacity for ' + r.number}
                    value={capacity}
                    onChange={(e) =>
                      set({ ...edits, [r.id]: { category, capacity: e.target.value } })
                    }
                  />
                </td>
                <td>{reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button
        type="button"
        disabled={!ready.length}
        onClick={() =>
          stage(
            ready
              .slice(0, 200)
              .map(({ r, category, capacity }) =>
                [r.id, r.number, r.floor, r.wing, r.section, category, capacity]
                  .map((v) => '"' + (v ?? '').replaceAll('"', '""') + '"')
                  .join(','),
              )
              .join('\n'),
          )
        }
      >
        Prepare {Math.min(200, ready.length)} for import preview
      </button>
    </details>
  );
}
