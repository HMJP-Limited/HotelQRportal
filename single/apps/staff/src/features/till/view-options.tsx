import { Grid2X2, List } from 'lucide-react';
import { useState } from 'react';
import './order-views.css';

export type TillView = 'list' | 'grid';
export type TillPeriod = 'shift' | 'last_shift' | 'all';

export function useTillView(actor: string) {
  const key = 'hotelqr.till.view.' + actor;
  // Display preferences do not belong in the desktop's protected transaction vault.
  const [view, setView] = useState<TillView>(() => {
    try {
      return localStorage.getItem(key) === 'grid' ? 'grid' : 'list';
    } catch {
      return 'list';
    }
  });
  const change = (value: TillView) => {
    setView(value);
    try {
      localStorage.setItem(key, value);
    } catch {
      // Keep the selected layout while this page is open.
    }
  };
  return [view, change] as const;
}

export function TillViewOptions({
  view,
  setView,
  period,
  setPeriod,
}: {
  view: TillView;
  setView: (v: TillView) => void;
  period: TillPeriod;
  setPeriod: (p: TillPeriod) => void;
}) {
  return (
    <div className="till-view-options">
      <label className="till-period-select">
        <span>Order period</span>
        <select
          aria-label="Order period"
          value={period}
          onChange={(e) => setPeriod(e.target.value as TillPeriod)}
        >
          <option value="shift">My shift</option>
          <option value="last_shift">My Last Shift</option>
          <option value="all">All dates</option>
        </select>
      </label>
      <div className="till-view-buttons" role="group" aria-label="Till order view">
        <button
          className="ops-button"
          type="button"
          aria-pressed={view === 'list'}
          onClick={() => setView('list')}
        >
          <List size={16} aria-hidden /> List
        </button>
        <button
          className="ops-button"
          type="button"
          aria-pressed={view === 'grid'}
          onClick={() => setView('grid')}
        >
          <Grid2X2 size={16} aria-hidden /> Grid
        </button>
      </div>
    </div>
  );
}
