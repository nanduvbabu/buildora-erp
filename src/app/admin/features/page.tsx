'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { PageHeader } from '@/components/ui/PageHeader';
import { FEATURES, GROUPS, featureById, type Feature } from '@/features/registry';
import { setFeature, setFeatures, useFeatures } from '@/features/flags';
import { FeatureIcon } from '@/features/icons';
import { Note, useMe } from '@/features/ui';
import s from '@/features/features.module.css';


export default function FeatureHub() {
  const { admin } = useMe(); const { ready, on, failed } = useFeatures(); const [busy, setBusy] = useState(''); const [msg, setMsg] = useState<{ t: 'bad' | 'good'; m: string } | null>(null); const [missing, setMissing] = useState<string[] | null>(null); const [codes, setCodes] = useState<number | null>(null);
  useEffect(() => {
    if (!admin) return; let live = true; void (async () => {
      const tables = [...new Set(FEATURES.map((f) => f.needsTable).filter(Boolean))] as string[];
      const gone = (await Promise.all(tables.map(async (t) => { const { error } = await supabase.from(t).select('id').limit(1); return error && (error.code === 'PGRST205' || error.code === '42P01') ? t : null; }))).filter(Boolean) as string[]; const c = await supabase.from('cost_codes').select('id').limit(1); if (live) { setMissing(gone); setCodes(c.data?.length ?? null); }
    })(); return () => { live = false; };
  }, [admin]);
  if (!admin) return <div className={s.page}><PageHeader title="Feature Hub" /><Note tone="bad">Only administrators can open this page.</Note></div>;
  const run = async (key: string, f: () => Promise<void>, good: string) => { if (busy) return; setBusy(key); setMsg(null); try { await f(); setMsg({ t: 'good', m: good }); } catch { setMsg({ t: 'bad', m: 'Not saved. Check your connection and try again.' }); } setBusy(''); };
  const blocked = (f: Feature) => !!f.needsTable && (missing?.includes(f.needsTable) ?? false);
  const toggle = (f: Feature) => { if (on.has(f.id)) return run(f.id, () => setFeature(f.id, false), `${f.name} is off. Its records are kept.`); const need = (f.needs || []).filter((x) => !on.has(x)); return run(f.id, () => (need.length ? setFeatures([f.id, ...need], true) : setFeature(f.id, true)), `${f.name} is on.${need.length ? ` ${need.map((x) => featureById(x)!.name).join(', ')} was switched on too, because it is needed.` : ''}`); };
  const available = FEATURES.filter((f) => !f.core && !blocked(f)); const allOn = available.every((f) => on.has(f.id));
  return (
    <div className={s.page}>
      <PageHeader group="Administration" title="Feature Hub" help="Switch on the extra tools your company needs. Switching one off hides its pages and never deletes records." actions={ready && <span className={s.muted}>{FEATURES.filter((f) => on.has(f.id)).length} of {FEATURES.length} on</span>} />
      {failed && <Note tone="bad">The switches could not be read, so only the core pages are shown. Refresh to try again.</Note>}{msg && <Note tone={msg.t}>{msg.m}</Note>}
      {!!missing?.length && <Note tone="warn"><strong>One setup step for {FEATURES.filter(blocked).length} features.</strong> Run the new files in <code>supabase/migrations</code> (from 20261228000001 on, in order) in your Supabase SQL editor.</Note>}
      {codes === 0 && on.has('cost-codes') && <Note tone="warn">There are no cost codes yet, so BOQ items and orders cannot be saved. <Link className={s.link} href="/modules/cost-codes">Add the starter list</Link></Note>}
      <div className={s.bar}><p className={s.muted}>Changes apply to everyone the next time they open or refresh the app. A switch hides or shows pages; who may see the data is still decided by roles and project teams.</p><button type="button" className={s.btn} disabled={!!busy || !ready || missing === null} onClick={() => void run('all', () => setFeatures(allOn ? FEATURES.filter((f) => !f.core).map((f) => f.id) : available.map((f) => f.id), !allOn), allOn ? 'Extra features are off.' : 'Every available feature is on.')}>{allOn ? 'Switch all off' : 'Switch all on'}</button></div>
      {GROUPS.map((g) => <section key={g} className={s.page} style={{ gap: 12 }} aria-label={g}><h2 className={s.h3}>{g}</h2><div className={s.cards}>{FEATURES.filter((f) => f.group === g).map((f) => { const live = on.has(f.id), stop = blocked(f); return (
        <article key={f.id} className={`${s.feat} ${live ? s.featOn : ''}`}><div className={s.featTop}><span className={s.featIcon}><FeatureIcon name={f.icon} size={18} /></span><h3 id={`h-${f.id}`}>{f.name}</h3>{f.core ? <span className={`${s.muted} ${s.small}`}>Always on</span> : <button type="button" role="switch" aria-checked={live} aria-labelledby={`h-${f.id}`} className={s.switch} disabled={!!busy || !ready || (stop && !live)} onClick={() => void toggle(f)} />}</div>
          <p style={{ color: 'var(--text-primary)' }}>{f.summary}</p><p><strong>Why:</strong> {f.why}</p>{f.seenIn && <p className={s.small}>Also in {f.seenIn}</p>}<div className={s.featFoot}>{stop ? <span className={s.small} style={{ color: 'var(--status-warning)' }}>Needs the setup step above</span> : live && !f.noPage ? <Link className={s.link} href={`/modules/${f.id}`}>Open</Link> : live ? <span className={`${s.muted} ${s.small}`}>Press / anywhere</span> : <span />}</div></article>); })}</div></section>)}
    </div>
  );
}
