import { useEffect, useState } from 'react';

const preferenceKey = 'hotelqr.staff.workspace-layout';
const smallTerminal = '(min-width: 700px) and (max-width: 1150px) and (max-height: 820px)';
type Layout = 'auto' | 'compact' | 'full';

function layoutValue(value: string | null): Layout {
  return value === 'compact' || value === 'full' ? value : 'auto';
}

export function useWorkspaceLayout() {
  const [media] = useState(() => window.matchMedia(smallTerminal));
  const [small, setSmall] = useState(media.matches);
  const [layout, setLayout] = useState(() => {
    try {
      return layoutValue(localStorage.getItem(preferenceKey));
    } catch {
      return 'auto' as const;
    }
  });

  useEffect(() => {
    const resize = () => setSmall(media.matches);
    const sync = (event: StorageEvent) => {
      if (event.storageArea === localStorage && (event.key === preferenceKey || event.key === null))
        setLayout(layoutValue(event.newValue));
    };
    media.addEventListener('change', resize);
    window.addEventListener('storage', sync);
    resize();
    return () => {
      media.removeEventListener('change', resize);
      window.removeEventListener('storage', sync);
    };
  }, [media]);

  function chooseLayout(value: string) {
    const preference = layoutValue(value);
    setLayout(preference);
    try {
      localStorage.setItem(preferenceKey, preference);
    } catch {
      // The preference still applies for this session when storage is unavailable.
    }
  }
  return { layout, chooseLayout, compact: layout === 'compact' || (layout === 'auto' && small) };
}
