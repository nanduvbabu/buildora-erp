'use client';
import { useEffect, useState } from 'react';
import { useFeatures } from './flags';
import { findAlerts, type Alert } from './alerts';
import { useMe } from './ui';

/** Everything waiting for this person, checked when a page opens and every five minutes while the tab is in view. */
export function useAlerts() {
  const { ready: flags, on } = useFeatures(); const { authId, money, admin, role } = useMe(); const [rows, setRows] = useState<Alert[] | null>(null);
  useEffect(() => {
    if (!flags) return; let live = true; const check = () => { if (document.visibilityState === 'visible') void findAlerts({ authId, money, admin, role }, on).then((a) => { if (live) setRows(a); }).catch(() => { if (live) setRows((r) => r || []); }); };
    check(); const t = setInterval(check, 5 * 60 * 1000); window.addEventListener('buildora:changed', check); return () => { live = false; clearInterval(t); window.removeEventListener('buildora:changed', check); };
  }, [flags, on, authId, money, admin, role]);
  return { rows: rows || [], ready: rows !== null, urgent: (rows || []).filter((r) => r.level === 2).length };
}
