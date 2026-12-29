import {
  BadgeCheck,
  Coffee,
  Banknote,
  BellRing,
  BookOpen,
  ClipboardCheck,
  CreditCard,
  HandCoins,
  History,
  Keyboard,
  Landmark,
  LockKeyhole,
  MonitorCheck,
  PackageCheck,
  Printer,
  ReceiptText,
  ShoppingBasket,
  Table2,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import type { StaffPage } from '../lib/staff-navigation.js';

export interface Topic {
  title: string;
  icon: LucideIcon;
  key?: string;
  keywords?: string;
  steps: [string, string][];
  tip: string;
}

const signIn: Topic[] = [
  {
    title: 'Sign in to the POS',
    icon: LockKeyhole,
    keywords: 'login password MFA passkey badge PIN',
    steps: [
      [
        'Use your own account',
        'Enter your work email and password. If offered, you can also use your registered passkey or staff badge and PIN.',
      ],
      [
        'Complete verification',
        'Follow the security prompt for your account. For browser sign-in, return to LadyLynx POS when prompted.',
      ],
      [
        'Check the workspace',
        'Confirm your name and hotel before starting. Open Guide again after sign-in for instructions for your role.',
      ],
    ],
    tip: 'Never share a password or verification code. Ask your manager for help if your invitation has expired.',
  },
  {
    title: 'Terminal approval',
    icon: MonitorCheck,
    keywords: 'new computer device access blocked',
    steps: [
      [
        'Start a sign-in',
        'A new computer may need approval. If you see an approval message, note the computer name and contact the Super Admin.',
      ],
      [
        'Confirm the computer',
        'The owner checks the device under QR Admin → POS Terminals and approves the correct outlet and receipt printer.',
      ],
      [
        'Sign in again',
        'If this till is restricted to one outlet, your account must be assigned only to that outlet. Ask the owner to check Roles & scope.',
      ],
    ],
    tip: 'Approval is for the computer. Every operator still signs in with their own account.',
  },
];

export function guideTopics(pages?: readonly StaffPage[], incoming = false): Topic[] {
  if (!pages) return signIn;
  const topics: Topic[] = [];
  const orders = pages.includes('/assisted-orders'),
    cashier = pages.includes('/assisted-orders/cashier');
  const first: Topic = {
    title: 'Start your shift',
    icon: BookOpen,
    keywords: 'home overview workspace access login guide',
    steps: [
      [
        'Check your station',
        'Confirm the hotel, terminal name and your own profile at the top. Check that the POS is online.',
      ],
      [
        'Choose a workspace',
        'Use the bottom bar or open More (F10) to search your available workspaces. Check the service outlet before working on an order.',
      ],
      cashier
        ? [
            'Open your till',
            'Choose Till (F6), select the outlet and enter your counted opening float. If the business day is closed, contact Finance.',
          ]
        : orders
          ? [
              'Take your first order',
              'Choose Order (F3) for a new guest order. Confirm the table, room or pickup location before adding items.',
            ]
          : [
              'Review the queue',
              'Open your assigned workspace, check the selected outlet or property and refresh before acting on outstanding work.',
            ],
    ],
    tip: 'Missing a workspace or outlet? Ask the owner to check Staff Management → Roles & scope in QR Admin. Sign in again after a change.',
  };
  topics.push(first);
  if (orders)
    topics.push({
      title: 'Executive orders',
      icon: BookOpen,
      keywords: 'hospitality director meal coverage supervisor',
      steps: [
        [
          'Request online',
          'Review an order, choose Executive order, select the account and purpose and send for confirmation. For hospitality include the occasion and guests.',
        ],
        [
          'Review decisions',
          'Open the address book beside Guide. The named person can confirm, return, reject or choose personal payment. Collect personal payments separately in Till.',
        ],
        [
          'Urgent instructions',
          'An independent supervisor can release within the hotel limits with a reason. For a QR order use Incoming orders → Details. Escalate disputes to Finance.',
        ],
      ],
      tip: 'Offline, hold a draft until connected. Never record hotel coverage as cash.',
    });
  if (
    orders ||
    cashier ||
    pages.includes('/runner') ||
    pages.includes('/kds') ||
    pages.includes('/manager')
  )
    topics.push({
      title: 'Breakfast register',
      icon: Coffee,
      keywords: 'morning guest room delivery complimentary supervisor',
      steps: [
        [
          'Confirm occupancy',
          'Open More → Breakfast register. Reception records initials or a booking reference for each occupied room and confirms vacant rooms. Unconfirmed rooms still need checking.',
        ],
        [
          'Record each guest',
          'One breakfast is included per occupied room each morning. Use Add guest for extras. Hotel policy may allow automatic extras or require another approver. Review overdue requests in Awaiting review. Record declines and no-shows separately.',
        ],
        [
          'Serve or deliver',
          'Enter the meal and choose restaurant or room delivery. Mark ready after preparation. Select everyone on the same trip before confirming delivery.',
        ],
        [
          'Verify collection',
          'Use Kitchen queue to accept, prepare and mark meals ready. Runners can claim a delivery or report a failed trip without billing. Restaurant service is free. Select 1 to the number of guests for delivery at ₦1,000 per unit. Confirm the bill, then verify payment in Till or with breakfast payment access. With reports permission, choose the service date and print Summary for all rooms. Use Period reports for weekly, monthly, yearly or custom totals.',
        ],
      ],
      tip: 'Stay online. Check the date, room and latest status before trying again. Reopening unserved requests requires correction access.',
    });
  if (orders)
    topics.push(
      {
        title: 'Place an order',
        icon: ShoppingBasket,
        key: 'F3',
        keywords: 'menu food add search F2 F8 cart items notes barcode SKU scanner camera Alt+B',
        steps: [
          [
            'Choose the destination',
            'Restaurant, Inner Bar and both Pool Bars start with Outlet pickup. Check the destination under Current order and select a room or table when needed.',
          ],
          [
            'Split orders',
            'Open More → Split orders. On a shared terminal choose the outlet under Receive alerts here. Only items sent to another outlet create a split. Select Sent from here to track them, or Received here to review incoming work. Local preparation shows tasks kept at this outlet. Choose a date to review past tickets.',
          ],
          [
            'Add items',
            'Press F2 to search or use the Categories icon on the left to see pictures for the current menu. Select a product, adjust quantities and use the pencil to add instructions.',
          ],
          [
            'Scan a product',
            'Select Scan ready or press Alt+B. Scan a barcode with an Enter suffix, type an exact SKU and press Enter, or select the camera. Choose a selling unit if prompted. Check the quantity after each scan.',
          ],
          [
            'Review with the guest',
            'Select an available payment method. Press F8 to review the items, destination, VAT, service charge and total.',
          ],
          [
            'Place once',
            'Choose Place order. Wait for the order number before starting another order.',
          ],
        ],
        tip: 'Selecting a payment method tells the cashier how the guest intends to pay. Payment still needs to be recorded.',
      },
      {
        title: 'Hold and resume',
        icon: ClipboardCheck,
        keywords: 'saved draft pause recover',
        steps: [
          [
            'Pause an order',
            'Choose Hold beside Current order to keep an unfinished basket on this computer.',
          ],
          [
            'Find your draft',
            'Return to the same outlet and open Saved. Hold any current basket first, then choose Resume on the correct draft.',
          ],
          [
            'Check before sending',
            'Recheck items, quantities, destination and payment method before reviewing the order.',
          ],
        ],
        tip: 'A held order has not been sent to the kitchen. Use My orders for orders you have already placed.',
      },
      {
        title: 'Table checks',
        icon: Table2,
        key: 'F4',
        steps: [
          ['Locate the table', 'Open Tables and select the correct outlet and table.'],
          [
            'Review the rounds',
            'Check the order numbers and items in each round with the guest. Compare outstanding and settled amounts.',
          ],
          [
            'Confirm the balance',
            'Use the outstanding amount when requesting payment. Give the relevant order numbers to the outlet cashier.',
          ],
        ],
        tip: 'Check the table and outlet together. Different outlets can have tables with the same number.',
      },
    );
  if (incoming)
    topics.push(
      {
        title: 'Incoming orders',
        icon: BellRing,
        key: 'F9',
        keywords: 'QR code alerts notifications sound volume tone',
        steps: [
          [
            'Review new tickets',
            'Open Incoming orders (F9). QR orders appear for staff covering that outlet. Choose Details to check the destination, items, guest notes and balance without clearing the alert.',
          ],
          [
            'Print or acknowledge',
            'Mark seen clears your alert. Print also clears it once Windows accepts the print job. If printing fails, retry or mark it seen manually. Choose View seen to reprint while the order awaits acceptance.',
          ],
          [
            'Set your alert',
            'Choose Enable sound, select a tone and set the volume. Use Test sound and check the Windows speaker volume.',
          ],
        ],
        tip: 'Mark seen acknowledges the alert. It does not collect payment or change the kitchen status.',
      },
      {
        title: 'My orders',
        icon: History,
        key: 'F7',
        keywords: 'past today reprint history all dates edit unpaid add remove',
        steps: [
          [
            'Find a sale',
            'Open My orders to see orders you placed today. Choose a day, Sunday–Saturday week, month, date range or All dates for earlier sales.',
          ],
          [
            'Check the details',
            'Search for the order number. Select the matching order and confirm the outlet, destination and amount due.',
          ],
          [
            'Correct an unpaid order',
            'Select Edit order. Add menu items or remove unprepared items, search for a reason or choose Other and explain, then review the new total. Save changes and tell the service unit. Print the revised bill if needed.',
          ],
          [
            'Give out the checks',
            'The first Guest Check prints two copies. Give one to the guest and the other to the service unit. Reprints produce one marked copy.',
          ],
          cashier
            ? [
                'Act on the order',
                'Choose Print, or Pay for an eligible unpaid order at an outlet where you have Cashier access.',
              ]
            : [
                'Print or request payment',
                'Choose Print. Ask the outlet cashier to record any outstanding payment.',
              ],
        ],
        tip: 'For orders placed by guests through a QR code, use Incoming orders. My orders shows your credited sales. For routed items, open Split sales from Till to take an unassigned portion or review payment.',
      },
    );
  if (pages.includes('/finance'))
    topics.push({
      title: 'Open a business day',
      icon: Landmark,
      keywords: 'finance outlet cash opening',
      steps: [
        [
          'Go to Finance',
          'Pick the correct property and outlet. Check whether a business day is already open.',
        ],
        [
          'Open the day',
          'If authorised, select Open business day, review the date and opening details and confirm.',
        ],
        [
          'Check collection mode',
          'Confirm the outlet uses cashier tills before asking the cashier to open a shift.',
        ],
      ],
      tip: 'If an earlier day is still open, check with the shift supervisor before closing it.',
    });
  if (cashier)
    topics.push(
      {
        title: 'Open the till',
        icon: ReceiptText,
        key: 'F6',
        keywords: 'cashier payments business day register',
        steps: [
          [
            'Select the outlet',
            'Open Till (F6). All my outlets combines your outstanding bills. Select a service outlet to manage its shift or review a bill to open that order. On smaller screens choose Cash till.',
          ],
          [
            'Check the business day',
            'If it is closed, ask Finance to open the outlet business day. If a shift is already open, confirm who owns it before continuing.',
          ],
          [
            'Count the float',
            'Enter the till name and actual opening float. Choose Open till and verify the register.',
          ],
        ],
        tip: 'Cashier access is outlet-specific. A role change requires a fresh sign-in.',
      },
      {
        title: 'Collect cash',
        icon: Banknote,
        keywords: 'cash payment change split partial tender',
        steps: [
          [
            'Find the bill',
            'In Till (F6), use Find a cash bill. Select the correct order and check the amount due.',
          ],
          [
            'Count the money',
            'Set Apply to bill to the amount being paid, including for a partial payment. Enter the actual cash handed over in Cash received.',
          ],
          [
            'Record collection',
            'Choose Record collection once. Wait for confirmation, return the displayed change and check the receipt.',
          ],
          [
            'Check the balance',
            'For a partial payment, confirm the remaining amount before collecting again.',
          ],
        ],
        tip: 'If the response is interrupted, check the last collection and balance before retrying. Never collect twice because a receipt did not print.',
      },
    );
  if (cashier)
    topics.push({
      title: 'Daily summary',
      icon: ClipboardCheck,
      keywords: 'print X Z report day cash Excel PDF',
      steps: [
        [
          'Review the day',
          'Choose Daily summary from Home, My orders or Till. Select Daily, Weekly, Monthly or Date range. A week starts on Sunday. Under Report, choose All my outlets for one personal report across the hotel. Print from selects the outlet for printing. My activity covers one outlet.',
        ],
        [
          'Check a shift',
          'Under Daily, choose Shift period and enter the start and end in hotel time. Select the date the shift began. An earlier end rolls into tomorrow. The next shift includes transactions at the end time. My current shift shows your drawer total. An interim X report leaves the till open.',
        ],
        [
          'Print or save',
          'Choose Full report for totals, items and transactions. Without transactions prints totals. Items sold only prints the sales item breakdown. Items not sold prints the stock checklist for products with no regular or executive units in the selected report. Orders only, Payments only and Not Paid print their respective lists. Not Paid lists the current balance for your orders in the selected period. Use the checkbox to choose the full or totals-only PDF. Excel includes all rows.',
        ],
        [
          'Finish',
          'Sync offline entries. Print Not Paid. Count and close the till and print the final Z report. Sign out. The next cashier signs in with their own account and uses Till → Handover → Details & payment to collect verified balances across dates.',
        ],
      ],
      tip: 'The owner can schedule automatic opening under Payment Settings → Business days. Previous days require manual reconciliation.',
    });
  if (cashier)
    for (const transfer of [true, false])
      topics.push({
        title: transfer ? 'Bank transfer' : 'POS terminal payment',
        icon: transfer ? Landmark : CreditCard,
        keywords:
          'manual payment transaction reference verify ' + (transfer ? 'credit' : 'card machine'),
        steps: [
          [
            'Look up the order',
            'In Till (F6), open POS & transfer if shown. Search by order number and choose Review payment.',
          ],
          [
            'Correct an unpaid bill',
            'Check the room or table and order number. Choose Change payment method, select an enabled option and choose a reason from the searchable list. Saving leaves the full balance due. For a recorded manual POS or transfer payment, open Daily summary, show transactions and choose Correct method. Check the actual receipt, enter the verified reference and choose a correction reason. Cashiers can correct their own payments. Managers and administrators can correct payments within scope. Send disputed or closed bills to Finance.',
          ],
          transfer
            ? [
                'Verify the bank credit',
                'Confirm the credit in the hotel’s bank records. Match the amount and reference to this order. A guest screenshot alone is insufficient.',
              ]
            : [
                'Verify the terminal slip',
                'Check that the physical POS terminal approved the transaction. Match the amount and use the transaction reference on the slip.',
              ],
          [
            'Record the payment',
            'Tick Use full balance or enter the exact amount received. Add the reference when available. For Moniepoint, select the terminal, channel and confirm the bank record with the full reference. Choose Mark paid once.',
          ],
          [
            'Check confirmation',
            'Verify that the order has cleared from outstanding payments and check the receipt.',
          ],
        ],
        tip: transfer
          ? 'If the transfer is pending or the amount differs, leave it unconfirmed and contact the supervisor.'
          : 'This records a payment already taken on the card terminal. Never enter the card number or PIN in the POS app.',
      });
  if (pages.includes('/kds'))
    topics.push({
      title: 'Kitchen and bar',
      icon: ClipboardCheck,
      keywords: 'prep tickets ready station',
      steps: [
        [
          'Choose your station',
          'Open the kitchen or bar workspace. Check the outlet and station filters.',
        ],
        [
          'Review the ticket',
          'Match the order number, quantities and special instructions. Clarify any allergy concern before preparation.',
        ],
        [
          'Update progress',
          'Accept the ticket and update its preparation stage. Mark it ready only when the items are ready for handoff.',
        ],
      ],
      tip: 'If a ticket seems missing, check the station and stage filters before preparing another copy.',
    });
  if (pages.includes('/runner'))
    topics.push({
      title: 'Deliver an order',
      icon: PackageCheck,
      keywords: 'runner delivery guest requests handoff',
      steps: [
        [
          'Choose a delivery',
          'Open Delivery or Runner and select the outlet. Check available deliveries and claim the correct order.',
        ],
        [
          'Check the destination',
          'Match the order number, items and table or room before leaving the station.',
        ],
        [
          'Complete the handoff',
          'Follow the delivery prompts and confirm completion after handing over the order. Report any issue to the shift lead.',
        ],
      ],
      tip: 'Check Guest requests separately for service requests at this outlet.',
    });
  topics.push(
    {
      title: 'Receipt printing',
      icon: Printer,
      keywords: 'paper reprint Xprinter printer Windows',
      steps: [
        [
          'Check the printer',
          'In the desktop header, open More header actions, then POS terminal. Check the receipt printer name and Installed printers.',
        ],
        [
          'Check the output',
          'Look at the paper, power and Windows print queue. Review My recent print jobs for a submitted job.',
        ],
        [
          'Reprint carefully',
          'Use Print when available. Confirm the order number and supply a reason if asked to reprint.',
        ],
      ],
      tip: 'If the queue name is wrong, ask the owner to update QR Admin → POS Terminals. A submitted job still needs a paper check.',
    },
    {
      title: 'Connection issues',
      icon: WifiOff,
      keywords: 'offline network error retry failed',
      steps: [
        [
          'Check the connection',
          'Open the connection indicator to sync menus and prices while online. Saved prices last up to 24 hours. Refresh after reconnecting. Breakfast, transfers and POS verification require a connection.',
        ],
        [
          'Protect unfinished work',
          orders
            ? 'Sign in with your PIN online and sync first. Offline PIN works for 12 hours on this till. Save unpaid orders, then open Saved to print guest checks or kitchen tickets. Cashiers can open Offline till with today’s synced business day, record cash or log POS and transfers, then count cash and close. Sign back in online as the same cashier. Choose More → Offline till and verify credited references before posting. Never collect again while reconciliation is pending.'
            : 'Keep the order number and check the latest status once the connection returns.',
        ],
        [
          'Verify before retrying',
          'Refresh and check the order or payment status. Ask a supervisor to resolve uncertain transactions.',
        ],
      ],
      tip: 'A queued order may still be waiting to reach the outlet. Confirm it has arrived before promising a preparation time.',
    },
  );
  if (cashier)
    topics.push({
      title: 'Close the till',
      icon: HandCoins,
      keywords: 'shift closeout count balance variance drawer',
      steps: [
        [
          'Review pending work',
          'Check outstanding bills and unresolved payments with the next operator or supervisor.',
        ],
        [
          'Count your drawer',
          'In Till (F6), open Close this till. Enter the actual Counted drawer cash.',
        ],
        [
          'Finish the shift',
          'Choose Submit count and close. Check the reported variance and report discrepancies to your supervisor.',
        ],
      ],
      tip: 'Closing a till ends your shift. Finance manages the outlet business day separately.',
    });
  topics.push({
    title: 'Lock or sign out',
    icon: BadgeCheck,
    keywords: 'handover switch account logout security',
    steps: [
      [
        'Finish your work',
        'Check outstanding tasks and hand over any issues. Complete any required shift closeout.',
      ],
      [
        'Secure the computer',
        'Press F12 or use the padlock to lock the POS. Switch operator in the profile menu also returns to secure sign-in. Use your profile menu to sign out at the end of your shift.',
      ],
      [
        'Switch operators',
        'Wait for the sign-in screen. The next operator must sign in with their own account.',
      ],
    ],
    tip: 'Never leave a shared computer signed in and unattended.',
  });
  topics.push({
    title: 'Keyboard shortcuts',
    icon: Keyboard,
    keywords: 'hotkeys function keys',
    steps: [
      [
        'F12 · Lock',
        'Lock before stepping away. Sign back in with your account or, if enabled, your badge and PIN.',
      ],
      ['F1 · Guide', 'Open these instructions. Escape closes the guide.'],
      ...(orders
        ? ([
            [
              'F2 · Search   /   F3 · Order',
              'Search the menu in Order, or open the order workspace.',
            ],
            [
              'F4 · Tables   /   F8 · Review',
              'View table checks or review the current order before placing it.',
            ],
          ] as [string, string][])
        : []),
      ...(cashier ? ([['F6 · Till', 'Open Cashier & payments.']] as [string, string][]) : []),
      ...(incoming
        ? ([
            ['F7 · My orders   /   F9 · Incoming', 'Review your sales or check new guest orders.'],
          ] as [string, string][])
        : []),
      [
        'F10 · More   /   F11 · Full screen',
        'Find a workspace or toggle full screen. F11 also exits kiosk mode.',
      ],
    ],
    tip: 'On some keyboards, hold Fn while pressing a function key.',
  });
  return topics;
}
