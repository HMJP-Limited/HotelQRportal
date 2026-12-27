import { Text } from './locale';
import { tint } from './theme';
import React, { useState } from 'react';
import { View } from 'react-native';
import { Sheet, Button, Field, s, useWork, money, green } from './ui';
import { minor } from './Action';

const topics = [
  [
    '',
    'Access and outlets',
    'Check the outlet name before each task. Use the outlet picker to change location. Only assigned outlets and permitted workspaces appear. Lock your screen before handing over the device.',
  ],
  [
    '/assisted-orders',
    'Taking an order',
    'Choose Order and confirm the outlet. Swipe the menu tabs to switch between Food, Drinks and Services. Complimentary requests go directly to the team. For shared baskets, scan the handover code with Scan SKU. Select a room, table or pickup. Review options, allergies and quantities, then confirm the guest and payment method. Check order history before repeating an interrupted order.',
  ],
  [
    '/assisted-orders',
    'Offline orders',
    'Use the saved catalogue for eligible cash, POS and transfer orders. Print a provisional check. Verify bank or terminal evidence before final settlement. Review the outbox when connected. Resolve price or availability changes before retrying. An unsynced order cannot issue a paid receipt.',
  ],
  [
    '/assisted-orders/cashier',
    'Cash and change',
    'Open a till for the current business day. Find the bill, choose Collect cash and enter the amount applied. Enter cash received or tap Exact cash. Check change before confirming.',
  ],
  [
    '/assisted-orders/cashier',
    'POS and transfers',
    'Confirm the bank credit or approved terminal slip. Match amount, currency and reference before confirming. Sending the amount to a terminal does not confirm payment.',
  ],
  [
    '/assisted-orders/cashier',
    'Recover a collection',
    'After a lost connection, open Home or Till and tap Check collection. This reads the original transaction. If no match is found, verify the original evidence before retrying the same request. Never take payment again to fix a printer error.',
  ],
  [
    '/assisted-orders/cashier',
    'Close a shift',
    'Review Daily summary → Current till shift. Reconcile collections, cash payouts and open payments. Count the drawer and close the till. View the final report under Closed shifts and days to check variance.',
  ],
  [
    '/kds',
    'Kitchen and bar',
    'Select your station. Check notes and allergens, then accept the ticket. Kitchen and bar tickets print separately. Update preparation status and mark ready only when the items are ready for pickup.',
  ],
  [
    '/runner',
    'Delivery',
    'Claim a ready order, confirm room or table, and check the handoff items. Record any issue before completing delivery. Review queued actions when back online.',
  ],
  [
    '/assisted-orders/table-checks',
    'Tables',
    'Choose the correct table and verify all rounds. The combined bill is a statement. Use Print centre for the paid receipt of each order.',
  ],
  [
    'print',
    'Printers and paper',
    'On Android, open Print centre → Printers. Select a destination and the matching roll. For Xprinter XP-80 select the 80 mm profile. Send a test ticket and check alignment before enabling silent printing. Use Check connection for status.',
  ],
  [
    'print',
    'Copies and interrupted jobs',
    'Preview the document. For a repeat job, check the paper first, then choose the reason for a marked copy. History records submissions on this device. A system dialog or successful send cannot confirm paper delivery.',
  ],
  [
    'summary',
    'Daily summary',
    'Choose your activity, open shift or a permitted reporting scope. Dates use the hotel time zone. X is interim and Z is final. Export A4 PDF or Excel for details, or print the roll summary. Share only with authorized recipients.',
  ],
  [
    '',
    'Notifications',
    'Open the bell to check and clear unread alerts. Enable push in your profile and allow notifications in device settings. Check the selected outlet, notification channel, sound volume and Do Not Disturb.',
  ],
] as const;
export function Guide({ close }: { close: () => void }) {
  const { access, client, o, online } = useWork();
  const [query, search] = useState('');
  const allowed = (path: string) => access.pages.some((p) => p.to === path);
  const summary = allowed('/assisted-orders') || access.has('accountant');
  const results = topics.filter(
    ([path, title, text]) =>
      (!path ||
        allowed(path) ||
        (path === 'summary' && summary) ||
        (path === 'print' && (summary || allowed('/kds')))) &&
      (title + ' ' + text).toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <Sheet title="Staff guide" close={close}>
      <Field label="Find a topic" value={query} onChangeText={search} />
      {!results.length && <Text style={s.small}>Try a different search.</Text>}
      {results.map(([, title, text]) => (
        <View style={s.card} key={title}>
          <Text style={s.h}>{title}</Text>
          <Text style={s.text}>{text}</Text>
        </View>
      ))}
      {!query.trim() && (
        <Drill
          key={o.id}
          online={online}
          submit={async (answers) => {
            await client.api('/staff/mobile/station/' + o.id, { type: 'assessment', answers });
          }}
        />
      )}
    </Sheet>
  );
}

// Deliberately local. No workspace, staff identity, payment, storage or printer access.
const menu = [
  ['Jollof rice', 400000],
  ['Grilled fish', 650000],
  ['Malt drink', 150000],
  ['Water', 50000],
  ['Fresh towels · Housekeeping', 100000],
] as const;
const fmt = (n: number) => money(n, 'NGN');
export function Practice() {
  const [open, show] = useState(false);
  return (
    <>
      <Button light title="Practice without signing in" onPress={() => show(true)} />
      {open && <Training close={() => show(false)} />}
    </>
  );
}
function Training({ close }: { close: () => void }) {
  const [drill, challenge] = useState(0),
    [result, answer] = useState('');
  const drills = [
    [
      'Three meals share two trays at ₦500 per tray.',
      'Enter 2 trays and verify ₦1,000',
      'Charge for all three dishes',
    ],
    [
      'One unpaid order needs an extra dish.',
      'Review changes and give a reason',
      'Repeat the whole order',
    ],
    [
      'An original guest check has already printed.',
      'Check both slips and request one marked copy',
      'Print two more originals',
    ],
    [
      'A bill includes food, a drink and towels.',
      'Send towels to Housekeeping and separate the food and bar tickets',
      'Send all three lines to the kitchen',
    ],
    [
      'The service is complimentary.',
      'Send the request to the selected room or table',
      'Add a cash payment',
    ],
    [
      'A managed update is due while a receipt is missing.',
      'Postpone maintenance and check print history',
      'Restart during printing',
    ],
    [
      'Two staff counted the same product differently.',
      'Recount the item together',
      'Add both counts',
    ],
    [
      'Android shows Letter for a thermal bill.',
      'Select the roll or use direct printing',
      'Print without checking the preview',
    ],
    [
      'An unsent job is waiting after a connection loss.',
      'Check paper and open Sync centre',
      'Print a second original',
    ],
    [
      'A report contains guest details.',
      'Share only with authorised staff',
      'Save to a public folder',
    ],
    [
      'A payment appears twice in a statement.',
      'Check the provider reference',
      'Submit both entries',
    ],
    [
      'A terminal request shows no result after a restart.',
      'Check the original in Terminal recovery',
      'Submit another debit',
    ],
    [
      'The backup printer produced a receipt.',
      'Confirm the copy and check the primary printer',
      'Send another original',
    ],
    [
      'A proof photo is waiting to upload.',
      'Reconnect and check the delivery assignment',
      'Mark the delivery complete without checking',
    ],
    [
      'The printer stopped halfway through a receipt.',
      'Check paper and use a marked copy',
      'Send a new original',
    ],
    ['The payment terminal timed out.', 'Verify the existing transaction', 'Send the amount again'],
    [
      'The connection dropped after saving a cash order.',
      'Check Sync centre after reconnecting',
      'Place the order again',
    ],
  ];
  const [stage, advance] = useState(0);
  const [paper, paperState] = useState<'ready' | 'empty' | 'printed' | 'copy'>('ready');
  const [opening, openFloat] = useState('0'),
    [counted, countCash] = useState('');
  const [variance, reconcile] = useState<number>();
  const journey = [
    'Accept ticket',
    'Start preparation',
    'Release for delivery',
    'Claim delivery',
    'Confirm handoff',
    'Review shift',
  ];
  const [sample, select] = useState('Restaurant');
  const [step, go] = useState(0),
    [table, choose] = useState('Table 1'),
    [cart, set] = useState(menu.map(() => 0)),
    [tender, type] = useState(''),
    [method, pay] = useState('Cash'),
    [change, due] = useState(0);
  const [networkStep, progress] = useState(0);
  const [trays, setTrays] = useState(1);
  const trainingCharge = sample === 'Rooms' && (cart[0] || cart[1]) ? trays * 50000 : 0;
  const total = trainingCharge + cart.reduce((n, q, i) => n + q * menu[i]![1], 0);
  const reset = () => {
    setTrays(1);
    progress(0);
    set(menu.map(() => 0));
    go(0);
    advance(0);
    paperState('ready');
    openFloat('0');
    countCash('');
    reconcile(undefined);
    type('');
    due(0);
    pay('Cash');
  };
  return (
    <Sheet title="Practice till" close={close}>
      <View style={[s.card, { backgroundColor: tint('#fff1d2') }]}>
        <Text style={s.cap}>Training only · {sample}</Text>
        {step === 0 && !total && (
          <View style={s.row}>
            {['Restaurant', 'Pool bar', 'Rooms'].map((v) => (
              <Button
                key={v}
                title={v}
                small
                light={sample !== v}
                onPress={() => {
                  select(v);
                  choose(v === 'Rooms' ? 'Room 201' : 'Table 1');
                }}
              />
            ))}
          </View>
        )}
        <Text style={s.small}>
          No live orders, payments or printing. Exit to discard this session.
        </Text>
      </View>
      <Text style={s.h}>
        {
          [
            '1 · Build an order',
            '2 · Review guest bill',
            '3 · Simulate payment',
            '4 · Sample receipt',
          ][step]
        }
      </Text>
      {!step ? (
        <View style={s.row}>
          {(sample === 'Rooms'
            ? ['Room 201', 'Room 104']
            : sample === 'Pool bar'
              ? ['Table 1', 'Table 4', 'Pickup']
              : ['Table 1', 'Room 104', 'Pickup']
          ).map((v) => (
            <Button small key={v} title={v} light={table !== v} onPress={() => choose(v)} />
          ))}
        </View>
      ) : (
        <Text style={s.text}>{table}</Text>
      )}
      {menu.map(
        ([label, price], i) =>
          (!step || !!cart[i]) && (
            <View key={label} style={s.row}>
              <View style={s.fill}>
                <Text style={s.text}>{label}</Text>
                <Text style={s.small}>{fmt(price * (step ? cart[i]! : 1))}</Text>
              </View>
              {!step && (
                <Button
                  small
                  light
                  title="−"
                  disabled={!cart[i]}
                  onPress={() => set(cart.map((q, j) => (i === j ? q - 1 : q)))}
                />
              )}
              <Text style={s.h}>{cart[i]}</Text>
              {!step && (
                <Button
                  small
                  title="+"
                  disabled={cart[i]! >= 99}
                  onPress={() => set(cart.map((q, j) => (i === j ? q + 1 : q)))}
                />
              )}
            </View>
          ),
      )}
      {!!trainingCharge && (
        <View style={s.card}>
          <Text style={s.h}>
            Trays · {trays} × {fmt(50000)} = {fmt(trainingCharge)}
          </Text>
          {step <= 1 && (
            <View style={s.row}>
              <Button small title="−" disabled={trays <= 1} onPress={() => setTrays(trays - 1)} />
              <Button small title="+" disabled={trays >= 99} onPress={() => setTrays(trays + 1)} />
            </View>
          )}
        </View>
      )}
      <Text style={[s.title, { color: green }]}>{fmt(total)}</Text>
      {step === 2 && (
        <>
          <View style={s.row}>
            {['Cash', 'POS', 'Transfer'].map((v) => (
              <Button
                key={v}
                small
                title={v}
                light={method !== v}
                onPress={() => {
                  pay(v);
                  type('');
                }}
              />
            ))}
          </View>
          {method === 'Cash' ? (
            <>
              <Field
                label="Cash received"
                keyboardType="decimal-pad"
                value={tender}
                onChangeText={type}
              />
              <Button small light title="Exact cash" onPress={() => type(String(total / 100))} />
            </>
          ) : (
            <Field label="Sample approved reference" value={tender} onChangeText={type} />
          )}
        </>
      )}
      {step === 3 && (
        <View style={s.card}>
          <Text style={s.cap}>Sample · Paid by {method}</Text>
          <Text style={s.text}>
            Balance {fmt(0)} · Change {fmt(change)}
          </Text>
          <Text style={s.small}>Training receipt · No financial value</Text>
          <Text style={s.small}>
            {method === 'Cash'
              ? 'Tendered ' + fmt(total + change)
              : 'Reference ending ' + tender.slice(-4)}
          </Text>
          {paper === 'empty' ? (
            <>
              <Text style={s.text}>Paper out · Job held</Text>
              <Button small title="Load paper and retry" onPress={() => paperState('printed')} />
            </>
          ) : paper === 'ready' ? (
            <View style={s.row}>
              <Button small title="Simulate receipt" onPress={() => paperState('printed')} />
              <Button small light title="Simulate paper out" onPress={() => paperState('empty')} />
            </View>
          ) : (
            <View style={s.card}>
              <Text style={s.cap}>
                {paper === 'copy' ? 'COPY · Guest request' : 'ORIGINAL'} · {sample} · {table}
              </Text>
              {menu.map(([item, price], i) =>
                cart[i] ? (
                  <Text style={s.text} key={item}>
                    {cart[i]} × {item} · {fmt(price * cart[i]!)}
                  </Text>
                ) : null,
              )}
              <Text style={s.h}>
                {fmt(total)} · {method}
              </Text>
              <Button small light title="Simulate marked copy" onPress={() => paperState('copy')} />
            </View>
          )}
          <Text style={s.h}>
            {table} · {stage}/{journey.length}
          </Text>
          {journey.slice(0, stage).map((v) => (
            <Text key={v} style={s.small}>
              ✓ {v}
            </Text>
          ))}
          {stage < journey.length ? (
            <Button small title={journey[stage]!} onPress={() => advance(stage + 1)} />
          ) : (
            <>
              <Text style={s.text}>
                Shift total · {method} · {fmt(total)} · 1 delivered
              </Text>
              <Field
                label="Opening float"
                value={opening}
                onChangeText={(v) => {
                  openFloat(v);
                  reconcile(undefined);
                }}
              />
              <Field
                label="Counted cash"
                value={counted}
                onChangeText={(v) => {
                  countCash(v);
                  reconcile(undefined);
                }}
              />
              <Button
                small
                title="Reconcile practice shift"
                disabled={!counted || paper === 'empty'}
                onPress={() =>
                  reconcile(minor(counted) - minor(opening) - (method === 'Cash' ? total : 0))
                }
              />
              {variance !== undefined && (
                <Text style={s.h}>
                  {variance === 0 ? 'Balanced' : 'Check variance'} · {fmt(variance)}
                </Text>
              )}
            </>
          )}
        </View>
      )}
      <Button
        disabled={!total}
        title={
          [
            'Review sample order',
            'Take sample payment',
            'Confirm sample payment',
            'New practice order',
          ][step]!
        }
        onPress={() => {
          if (step === 3) return reset();
          if (step === 2) {
            if (method === 'Cash') {
              const received = minor(tender);
              if (received < total) throw Error('Check the amount received.');
              due(received - total);
            } else if (tender.trim().length < 4) throw Error('Enter a sample reference.');
          }
          go(step + 1);
        }}
      />
      {step > 0 && step < 3 && <Button light title="Back" onPress={() => go(step - 1)} />}
      <View style={s.card}>
        <Text style={s.h}>
          Recovery practice · {drill + 1}/{drills.length}
        </Text>
        <Text style={s.text}>{drills[drill]![0]}</Text>
        {[1, 2]
          .map((n) => (drill % 2 ? 3 - n : n))
          .map((n) => (
            <Button
              small
              light
              key={n}
              title={drills[drill]![n]!}
              onPress={() => answer(n === 1 ? 'Correct' : 'Try again · avoid a duplicate')}
            />
          ))}
        {!!result && <Text style={s.text}>{result}</Text>}
        {result === 'Correct' && (
          <Button
            small
            title="Next"
            onPress={() => {
              challenge((drill + 1) % drills.length);
              answer('');
            }}
          />
        )}
      </View>
      <View style={s.card}>
        <Text style={s.h}>Connection loss drill</Text>
        <Text style={s.small}>
          {
            [
              'Training only · No live orders',
              'Offline · Queue the practice basket once',
              '1 waiting · Keep the original request',
              'Response lost · The till may already have accepted the order. Check before retrying.',
              'Found the original request · 1 order accepted, 0 duplicates',
            ][networkStep]
          }
        </Text>
        <Button
          light
          title={
            [
              'Disconnect practice till',
              'Queue sample order',
              'Reconnect and lose acknowledgement',
              'Check original request',
              'Restart drill',
            ][networkStep]!
          }
          onPress={() => progress((networkStep + 1) % 5)}
        />
      </View>
      <Drill />
      <Button small light title="Exit practice" onPress={close} />
    </Sheet>
  );
}

const cases = [
  {
    q: 'A till loses its connection after submitting a card payment. What comes first?',
    a: ['Retry the charge', 'Check the provider reference and payment queue'],
    correct: 1,
  },
  {
    q: 'The printer stopped after receiving part of a bill. What should you do?',
    a: [
      'Check output and issue a marked copy if needed',
      'Clear history and print another original',
    ],
    correct: 0,
  },
  {
    q: 'A queued cash order now has a different price. What should you do?',
    a: ['Submit the old price', 'Review the change and confirm it with the guest'],
    correct: 1,
  },
  {
    q: 'The next operator needs the station. What should you do?',
    a: ['Resolve pending work, hand over and sign out', 'Share your PIN'],
    correct: 0,
  },
  {
    q: 'A payment appears in an unmatched batch. What closes the exception?',
    a: [
      'Changing a personal follow-up label',
      'Verification against the payment record and provider',
    ],
    correct: 1,
  },
];
function Drill({
  online = false,
  submit,
}: {
  online?: boolean;
  submit?: (answers: number[]) => Promise<void>;
}) {
  const [saved, save] = useState(false);
  const [answers, record] = useState<number[]>([]);
  const n = answers.length,
    current = cases[n];
  return (
    <View style={s.card}>
      <Text style={s.h}>
        Station assessment · {n}/{cases.length}
      </Text>
      {current ? (
        <>
          <Text style={s.text}>{current.q}</Text>
          {current.a.map((label, i) => (
            <Button key={label} light title={label} onPress={() => record([...answers, i])} />
          ))}
        </>
      ) : (
        <>
          <Text style={s.text}>
            Score · {cases.filter((c, i) => c.correct === answers[i]).length}/{cases.length}
          </Text>
          {cases.map(
            (c, i) =>
              answers[i] !== c.correct && (
                <View key={c.q}>
                  <Text style={s.small}>{c.q}</Text>
                  <Text style={s.text}>{c.a[c.correct]}</Text>
                </View>
              ),
          )}
          {submit && (
            <Button
              title={saved ? 'Assessment recorded' : 'Record assessment'}
              disabled={saved || !online}
              onPress={async () => {
                await submit(answers);
                save(true);
              }}
            />
          )}
          <Button
            title="Try again"
            onPress={() => {
              save(false);
              record([]);
            }}
          />
        </>
      )}
    </View>
  );
}
