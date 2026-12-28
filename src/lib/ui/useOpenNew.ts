import { useEffect, useRef } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

/** Opens the page's "new" pop-up when the address ends in ?new=1, then tidies the address so the same link works again. */
export function useOpenNew(open: () => void, ready = true) {
  const asked = useSearchParams()?.get('new') === '1'; const path = usePathname(); const run = useRef(open);
  useEffect(() => { run.current = open; });
  // Next.js follows history.replaceState only once its own start-up effects have run, so wait one tick.
  useEffect(() => { if (!asked || !ready) return; const t = setTimeout(() => { window.history.replaceState(null, '', path || '/'); run.current(); }); return () => clearTimeout(t); }, [asked, ready, path]);
}
