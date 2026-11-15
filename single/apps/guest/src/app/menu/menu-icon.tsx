export function MenuIcon({
  name,
}: {
  name: 'search' | 'filter' | 'close' | 'arrow' | 'basket' | 'check' | 'minus';
}) {
  const path = {
    search: 'm20 20-5-5M3 9a6 6 0 1 0 12 0A6 6 0 0 0 3 9',
    filter: 'M4 7h16M7 12h10M10 17h4',
    close: 'm6 6 12 12M6 18 18 6',
    arrow: 'M4 12h16m-6-6 6 6-6 6',
    basket: 'm4 7 2 12h12l2-12H4Zm4 0 2-4m6 4-2-4M10 11v4m4-4v4',
    check: 'm5 12 4 4L19 6',
    minus: 'M5 12h14',
  };
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={path[name]} />
    </svg>
  );
}
