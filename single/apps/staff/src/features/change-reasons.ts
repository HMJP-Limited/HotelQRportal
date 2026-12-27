// Keep the label readable by existing RC48 review and audit screens.
// Search aliases are never submitted.
const wrongMethod = ['Wrong payment method selected', 'staff error incorrect entry mistake'];
const reasons = {
  order: [
    ['Guest added an item', 'extra additional more'],
    ['Guest removed an item', 'cancel remove unwanted'],
    ['Guest changed an item', 'replace swap substitute dish'],
    ['Incorrect item entered', 'wrong product staff mistake'],
    ['Incorrect quantity entered', 'wrong number count units'],
    ['Duplicate item entered', 'twice double repeated'],
    ['Item unavailable', 'sold out stock kitchen bar'],
    ['Change of portion or size', 'variation quantity'],
    ['Change of sides or extras', 'modifier topping side dish options'],
    ['Change of preparation instructions', 'kitchen notes allergy dietary'],
    ['Guest count changed', 'people persons covers'],
    ['Delivery or tray count changed', 'room service trays'],
    ['Service charge adjustment', 'fee waiver correction'],
  ],
  unpaid: [
    ['Guest requested a different method', 'preference cash pos card transfer'],
    wrongMethod,
    ['Original method no longer available', 'disabled checkout'],
    ['Payment terminal unavailable', 'pos machine offline fault network'],
    ['Card payment declined', 'pos rejected failed'],
    ['Bank transfer failed', 'unsuccessful'],
    ['Cash unavailable', 'change'],
    ['Room charge unavailable', 'folio'],
  ],
  recorded: [
    wrongMethod,
    ['Verified receipt differs from entry', 'pos terminal slip card mismatch'],
    ['Verified bank credit differs from entry', 'transfer statement mismatch'],
    ['Reconciliation identified an entry error', 'audit settlement finance shift'],
    ['Supervisor confirmed a recording error', 'manager correction'],
  ],
};
export type ChangeKind = keyof typeof reasons;
export const other = 'Other';
const prefix = other + ' — ';
export const maxDetail = 200 - prefix.length;
export function matchingReasons(kind: ChangeKind, query: string) {
  const words = query.toLowerCase().trim().split(/\s+/);
  return [...reasons[kind], [other, 'custom explain specify']]
    .filter((row) => words.every((word) => row.join(' ').toLowerCase().includes(word)))
    .map(([label]) => label);
}
export function decodeReason(saved: string) {
  return saved.startsWith(prefix)
    ? { choice: other, detail: saved.slice(prefix.length) }
    : { choice: saved, detail: '' };
}
export function auditReason(choice: string, detail: string) {
  if (choice !== other) return choice;
  const text = detail.trim();
  return text.length >= 5 && text.length <= maxDetail ? prefix + text : '';
}
