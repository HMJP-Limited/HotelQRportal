export const guide = [
  {
    id: 'void',
    terms: ['void', 'cancel', 'reverse', 'refund'],
    answer:
      'To request a full void, select Request void on the order or start a request here. Enter the full order ID and explain why the order should be voided. A reviewer checks the order and any existing payment before taking action.',
  },
  {
    id: 'executive',
    terms: ['executive', 'convert', 'director', 'owner', 'internal'],
    answer:
      'Use Request Executive order on an eligible unpaid order. In the reason, explain who requested the order and why. An authorised reviewer verifies the account and uses Executive orders to convert it.',
  },
  {
    id: 'payment',
    terms: ['till', 'payment', 'paid', 'pos', 'cash', 'transfer', 'balance', 'pending', 'collect'],
    answer:
      'Open Till and find the order by its full ID. Check its outstanding balance and verify the POS slip or bank credit before recording payment. Open Reminders here to see balances you can follow up.',
  },
  {
    id: 'orders',
    terms: ['order', 'search', 'find', 'item', 'barcode', 'menu', 'product', 'place'],
    answer:
      'Use Order to add products, then choose a room, table or pickup and review the order. In My orders, you can find your orders by record ID, room, table, label or item name.',
  },
  {
    id: 'print',
    terms: ['printer', 'print', 'printing', 'receipt', 'check', 'xprinter'],
    answer:
      'In My orders or Till, select the order and choose Print bill or receipt. To check the installed printer on desktop, open View → POS terminal.',
  },
  {
    id: 'reports',
    terms: ['reports', 'report', 'summary', 'sales', 'shift', 'handover'],
    answer:
      'Open Finance → Sales summaries on desktop, or Sales summaries on the Staff Portal. Select the reporting period and shift before previewing or printing. In Till, use Handover to review pending payments at the end of a shift.',
  },
  {
    id: 'breakfast',
    terms: ['breakfast', 'meal', 'delivery', 'room', 'trays'],
    answer:
      'Open Operations → Breakfast register on desktop. Select the service date and room, then record the breakfast outcome. Open Breakfast receipts for room delivery charges or use the register to preview breakfast reports.',
  },
  {
    id: 'split',
    terms: ['split', 'kitchen', 'bar', 'ticket', 'receiving'],
    answer:
      'Open Orders → Split orders on desktop, or Split orders on the Staff Portal, to see the tickets assigned to your outlet. Select the ticket to review its items and update preparation status.',
  },
  {
    id: 'stock',
    terms: ['inventory', 'stock', 'sku', 'catalogue', 'store'],
    answer:
      'Open Management on desktop, or Store & Inventory or Product Catalogue on the Staff Portal. The displayed pages depend on your assignments and grants.',
  },
  {
    id: 'account',
    terms: ['password', 'badge', 'login', 'sign', 'pin', 'profile', 'passkey'],
    answer:
      'Open File → My account security on desktop, or My account security on the Staff Portal. For PIN and saved profiles on desktop, use File → My PIN & profile.',
  },
] as const;

export type Topic = (typeof guide)[number]['id'];
export const helpStart =
  'Ask about orders, payments, printing, reports, breakfast, stock or account access. To send an order request, choose Request void or Request Executive order.';

export function guideMatch(question: string) {
  // Build provider input from a vocabulary maintained here. The original question never leaves the API.
  const words = new Set(question.toLowerCase().match(/[a-z]+/g));
  const matches = guide
    .map((topic) => ({
      topic,
      terms: topic.terms.filter((term) => words.has(term)),
    }))
    .filter((result) => result.terms.length);
  const wordsForProvider = [...new Set(matches.flatMap((result) => result.terms))].sort();
  const best = matches.sort((a, b) => b.terms.length - a.terms.length)[0];
  return { topic: best?.topic, wordsForProvider };
}

export async function supportReply(
  message: string,
  lookup: (
    topic: Topic | undefined,
    terms: string[],
    signal: AbortSignal,
  ) => Promise<(typeof guide)[number] | undefined>,
  signal = AbortSignal.timeout(11_000),
) {
  const local = guideMatch(message);
  let matched: (typeof guide)[number] | undefined;
  if (local.wordsForProvider.length && !signal.aborted) {
    let complete: (() => void) | undefined;
    const deadline = new Promise<undefined>((resolve) => {
      complete = () => resolve(undefined);
      signal.addEventListener('abort', complete, { once: true });
    });
    try {
      matched = await Promise.race([
        lookup(local.topic?.id, local.wordsForProvider, signal),
        deadline,
      ]);
    } catch {
      // Support guidance must remain available even if the AI route fails unexpectedly.
    } finally {
      if (complete) signal.removeEventListener('abort', complete);
    }
  }
  const topic = matched ?? local.topic;
  return {
    answer: topic?.answer ?? helpStart,
    topic: topic?.id ?? null,
    source: matched ? ('ai' as const) : ('guide' as const),
  };
}
