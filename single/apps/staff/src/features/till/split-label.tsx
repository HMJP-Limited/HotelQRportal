import './split-label.css';
export function SplitLabel({ bill }: { bill?: { split?: boolean; breakfast?: boolean } | null }) {
  return (
    <>
      {bill?.breakfast && <span className="till-split-label">Breakfast</span>}{' '}
      {bill?.split ? <span className="till-split-label">Split</span> : null}
    </>
  );
}
