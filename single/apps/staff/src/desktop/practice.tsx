import { staffPortalDesign, type StaffPortalTheme } from '@hotelqr/contracts';
import { useEffect, useState } from 'react';
import { orderTotals } from '@hotelqr/contracts';
import { Desk, Modal } from './desk.js';
import {
  ItemEditor,
  type Context,
  type Item,
  type Quote,
  type Line,
} from '../features/assisted-orders/page.js';
import { pos } from './bridge.js';
import { methodNames, type Method } from '../features/assisted-orders/payment-result.js';

const outlets = ['Restaurant', 'Outside Pool Bar'].map((name) => ({
  id: name,
  name,
  open: true,
  property: 'Practice',
  propertyId: 'practice',
}));
const pricing = { vatRate: 0.075, serviceChargeRate: 0.1 };
export function Practice() {
  const [items, set] = useState<Item[]>([]),
    [outlet, choose] = useState(outlets[0].id),
    [destination, locate] = useState(''),
    [lines, update] = useState<Line[]>([]),
    [method, select] = useState<Method>('manual_pos'),
    [editing, edit] = useState(''),
    [quote, review] = useState<Quote | null>(null),
    [done, finish] = useState(false),
    [error, tell] = useState(''),
    [theme, apply] = useState('heritage_desk');
  useEffect(() => {
    const d = staffPortalDesign(theme as StaffPortalTheme);
    Object.assign(document.documentElement.dataset, {
      staffTheme: theme,
      staffFamily: d.family,
      staffNavigation: d.navigation,
      staffLayout: d.layout,
    });
  }, [theme]);
  useEffect(() => {
    if (!pos) {
      set(
        ['Jollof rice', 'Chicken', 'Soup', 'Salad', 'Juice', 'Water', 'Tea', 'Coffee'].map(
          (name, index) => ({
            id: 'practice-' + index,
            name,
            priceMinor: String([5000, 3500, 2000, 1100, 1200, 500, 700, 1100][index]! * 100),
            allergenTags: [],
            modifierGroups: [],
          }),
        ),
      );
      return;
    }
    void fetch('/samples/items.json')
      .then((r) => r.json())
      .then(set)
      .catch(() => tell('Unable to load training catalogue.'));
  }, []);
  const menu: Context = {
    items,
    pricing,
    roomPricing: pricing,
    paused: false,
    currency: 'NGN',
    cardAvailable: false,
    rooms: [{ id: '102', number: '102', roomChargeAvailable: false }],
    tables: Array.from({ length: 12 }, (_, i) => ({
      id: String(i + 1),
      label: String(i + 1).padStart(2, '0'),
    })),
  };
  const item = items.find((i) => i.id === editing);
  return (
    <div style={{ '--staff-topbar-height': '54px' } as React.CSSProperties}>
      <header className="pos-practice">
        <b>HotelQR</b>
        <strong>
          Practice{' '}
          <small className="pos-version" dir="ltr">
            {pos ? 'v' + pos.version : 'Training'}
          </small>
        </strong>
        <span>Sample prices · No live orders or payments</span>
        <button
          className="pos-staff-sign-in"
          onClick={() => (pos ? void pos.staffSignIn() : location.assign('/'))}
        >
          {pos ? 'Staff sign-in' : 'Leave practice'}
        </button>
        <select aria-label="Theme" value={theme} onChange={(e) => apply(e.target.value)}>
          <option value="heritage_desk">Heritage</option>
          <option value="slate_operations">Slate</option>
          <option value="graphite_night">Graphite</option>
        </select>
        <button
          onClick={() =>
            pos ? void pos.fullscreen() : void document.documentElement.requestFullscreen()
          }
        >
          Full screen
        </button>
      </header>
      <Desk
        user="practice"
        outlets={outlets}
        outletId={outlet}
        destination={destination}
        label={outlet + ' · ' + (destination.replace('/', ' ') || 'Draft')}
        menu={menu}
        loading={!items.length && !error}
        failed={!!error}
        retry={() => window.location.reload()}
        setOutlet={(v) => {
          choose(v);
          locate('');
        }}
        setDestination={locate}
        lines={lines}
        setLines={update}
        payment={
          <label>
            Payment method
            <select value={method} onChange={(e) => select(e.target.value as Method)}>
              {(['manual_pos', 'manual_transfer', 'cash_on_delivery'] as const).map((m) => (
                <option key={m} value={m}>
                  {methodNames[m]}
                </option>
              ))}
            </select>
          </label>
        }
        method={method}
        allowed={!!lines.length && !!destination && !!outlet}
        busy={false}
        review={() =>
          review({
            ...orderTotals(
              lines.map((l) => ({ linePriceMinor: l.quantity * l.unitPriceMinor })),
              pricing,
            ),
            currency: 'NGN',
          })
        }
        quote={quote}
        cancel={() => review(null)}
        place={() => {
          review(null);
          finish(true);
          update([]);
          locate('');
        }}
        edit={edit}
        editor={
          item && (
            <ItemEditor
              existing={lines}
              outletId="practice"
              item={item}
              currency="NGN"
              onClose={() => edit('')}
              onAdd={(l) => {
                update([...lines, l]);
                edit('');
              }}
            />
          )
        }
        error=""
        extras={null}
        extraCount={0}
        connected
        offlineOrder={false}
      />
      {done && (
        <Modal title="Practice complete" close={() => finish(false)}>
          <div className="pos-review">
            No order or payment was sent to the hotel.
            <button className="pos-action" onClick={() => finish(false)}>
              Start another order
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
