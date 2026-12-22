import './split-label.css';
export function SplitLabel({ bill }: { bill?: { split?: boolean } | null }) {
  return bill?.split ? <span className="till-split-label">Split</span> : null;
}
