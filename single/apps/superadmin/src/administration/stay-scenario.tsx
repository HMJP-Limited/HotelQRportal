import { useState } from 'react';
type Band = {
  start: string;
  end: string;
  priority: number;
  weekdays: number[];
  minStay: number;
  name: string;
};
export function clashes(bands: Band[], dates: string[]) {
  return dates.flatMap((day) => {
    const matches = bands.filter(
      (b) =>
        b.start <= day &&
        b.end >= day &&
        b.weekdays.includes(new Date(day).getUTCDay()) &&
        b.minStay <= dates.length,
    );
    if (!matches.length) return [day + ' · no matching rate'];
    const top = Math.max(...matches.map((x) => x.priority));
    const tied = matches.filter((x) => x.priority === top);
    return tied.length > 1 ? [day + ' · equal priority ' + tied.map((t) => t.name).join(', ')] : [];
  });
}
export function scenario(
  total: number,
  rooms: number,
  sold: number,
  cancel: number,
  noShow: number,
  penalty: number,
  early: number,
  late: number,
) {
  const arrivals = sold - cancel - noShow;
  if (
    ![rooms, sold, cancel, noShow, early, late, penalty, total].every(
      (n) => Number.isSafeInteger(n) && n >= 0 && n <= 2147483647,
    ) ||
    rooms < 1 ||
    sold > rooms ||
    arrivals < 0 ||
    penalty > 100
  )
    return;
  return {
    arrivals,
    occupancy: ((arrivals * 100) / rooms).toFixed(1),
    gross: arrivals * (total + early + late) + noShow * Math.round((total * penalty) / 100),
  };
}
export function StayScenario({
  start,
  end,
  guests,
  bands,
  quote,
}: {
  start: string;
  end: string;
  guests: number;
  bands: Band[];
  quote: (count: number) => Promise<number>;
}) {
  const [inputs, set] = useState([1, 0, 2, 1, 1, 0, 0, 0, 0, 0, 0]),
    [result, show] = useState(''),
    [busy, wait] = useState(false);
  const [adults, children, max, stock, sold, cancel, noShow, penalty, early, late, childFee] =
    inputs;
  const n = (Date.parse(end) - Date.parse(start)) / 86400000;
  const errors = !(n > 0 && n <= 365)
    ? ['Select a stay of 1 to 365 nights']
    : clashes(
        bands,
        Array.from({ length: n }, (_, i) =>
          new Date(Date.parse(start) + i * 86400000).toISOString().slice(0, 10),
        ),
      );
  async function forecast() {
    wait(true);
    try {
      if (
        !inputs.every((x) => Number.isInteger(x) && x >= 0) ||
        adults < 1 ||
        adults + children !== guests ||
        guests > max ||
        max > 100
      )
        throw Error(
          'Match the quoted guest total and the room capacity. At least one adult is required.',
        );
      const total = await quote(guests);
      const r = scenario(
        total + children * childFee * n * 100,
        stock,
        sold,
        cancel,
        noShow,
        penalty,
        early * 100,
        late * 100,
      );
      if (!r) throw Error('Check room counts, charges and penalty percentage.');
      show(
        r.arrivals +
          ' stays · ' +
          r.occupancy +
          '% occupancy · ₦' +
          (r.gross / 100).toLocaleString('en-NG') +
          ' projected gross',
      );
    } catch (e) {
      show(e instanceof Error ? e.message : 'Check the quotation');
    } finally {
      wait(false);
    }
  }
  return (
    <details>
      <summary>Forecast occupancy, cancellations and charges</summary>
      <p>
        Use one room type and the quotation dates above. All guests count towards occupancy.
        Additional child fees are per night. Early and late fees apply to each occupied stay.
        Cancellations are fully refunded. No-show penalties apply to the stay quote with child fees.
        This estimate creates no charge.
      </p>
      <fieldset disabled={busy}>
        {[
          'Adults',
          'Children',
          'Room capacity',
          'Available rooms',
          'Reservations',
          'Cancellations',
          'No-shows',
          'No-show penalty %',
          'Early arrival ₦',
          'Late departure ₦',
          'Additional child fee ₦',
        ].map((label, i) => (
          <label key={i}>
            {label}
            <input
              type="number"
              min={0}
              value={inputs[i]}
              onChange={(e) => {
                set(inputs.map((v, j) => (j === i ? Number(e.target.value) : v)));
                show('');
              }}
            />
          </label>
        ))}
      </fieldset>
      {errors.slice(0, 6).map((t) => (
        <p key={t}>{t}</p>
      ))}
      <button type="button" disabled={busy || !!errors.length} onClick={forecast}>
        Calculate forecast
      </button>
      <p role="status">{result}</p>
    </details>
  );
}
