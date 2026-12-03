export function MenuIcon({
  name,
}: {
  name:
    | 'receipt'
    | 'bell'
    | 'sound'
    | 'search'
    | 'filter'
    | 'close'
    | 'arrow'
    | 'basket'
    | 'check'
    | 'minus'
    | 'eye'
    | 'categories'
    | 'cartPlus'
    | 'globe'
    | 'chevron';
}) {
  const path = {
    receipt:
      'M6 3l2 1.5L10 3l2 1.5L14 3l2 1.5L18 3v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 21zM9 8h6M9 12h6M9 16h3',
    bell: 'M5 17h14l-2-4V9a5 5 0 0 0-10 0v4zM10 20a2 2 0 0 0 4 0',
    sound: 'M3 9h4l5-4v14l-5-4H3zM15 9a5 5 0 0 1 0 6m3-9a9 9 0 0 1 0 12',
    globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c-4 4-4 14 0 18 4-4 4-14 0-18Z',
    chevron: 'm6 9 6 6 6-6',
    eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm7 0a3 3 0 1 0 6 0 3 3 0 0 0-6 0',
    categories: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    cartPlus: 'M2 4h3l3 12h10l3-9h-5m-6 0h5m-2.5-2.5v5M9 20h.01M17 20h.01',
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
