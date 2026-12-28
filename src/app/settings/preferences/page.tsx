'use client';

import { PageHeader } from '@/components/ui/PageHeader';
import { ThemePicker } from '@/features/ThemePicker';
import { Facts } from '@/features/ui';
import s from '@/features/features.module.css';

export default function PreferencesPage() {
  return (
    <div className={s.page}>
      <PageHeader group="Administration" title="Preferences" help="How the app looks on this device, and the formats it uses." />
      <section className={s.panel}><h2 className={s.h3}>Colours</h2><ThemePicker /></section>
      <section className={s.panel}><h2 className={s.h3}>Formats</h2><Facts items={[['Currency', 'Indian rupee (₹), lakh and crore'], ['Dates', new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })], ['Time zone', `${Intl.DateTimeFormat().resolvedOptions().timeZone}, from this device`]]} /><p className={s.muted}>GST, TDS, PF and ESI follow Indian rules, so the currency is fixed.</p></section>
    </div>
  );
}
