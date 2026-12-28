import { useEffect, useState } from 'react';
import { getCompanySettings } from '@/lib/services/settingsService';

export interface Support { email: string; phone: string; ready: boolean }
/** Who to call for help. Set on the Company profile page; a hosted copy can also ship with defaults. */
export function useSupport(): Support {
  const [s, setS] = useState<Support>({ email: process.env.NEXT_PUBLIC_SUPPORT_EMAIL || '', phone: process.env.NEXT_PUBLIC_SUPPORT_PHONE || '', ready: false });
  useEffect(() => {
    let live = true;
    const load = () => getCompanySettings().then((d) => { if (live) setS((p) => ({ email: d.support_email || p.email, phone: d.support_phone || p.phone, ready: true })); }).catch(() => { if (live) setS((p) => ({ ...p, ready: true })); });
    void load(); window.addEventListener('buildora:settings', load); return () => { live = false; window.removeEventListener('buildora:settings', load); };
  }, []);
  return s;
}
