'use client';
import { cloneElement, useEffect, useId, useRef, type ReactElement, type ReactNode } from 'react';
import { AlertTriangle, CalendarDays, ClipboardList, FolderKanban, Gauge, IndianRupee, Package, ShieldAlert, TrendingUp, Users, X, type LucideIcon } from 'lucide-react';
import { useAuth } from '@/lib/context/AuthContext';
import { canWrite, seesMoney } from '@/lib/utils/roles';
import { askConfirm } from '@/lib/ui/dialogs';
import { KpiCard } from '@/components/ui/KpiCard';
import { isAdmin } from './registry';
import type { Row } from './data';
import { n } from './calc';
import s from './features.module.css';

export const rupees = (v: unknown, digits = 0) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: digits }).format(n(v));
export const showDate = (v?: string | null) => (v ? new Date(v.length === 10 ? `${v}T00:00:00` : v).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '–');
export const showTime = (v?: string | null) => (v ? new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' }) : '–');

/** What the signed-in person may do on the new pages. The database rules still decide in the end. */
export function useMe() {
  const { user } = useAuth(); const role = user?.role || '';
  return { user, role, authId: (user as Row | null)?.auth_id as string | undefined, employeeId: user?.employee_id, admin: isAdmin(role), money: seesMoney(role), write: canWrite(role) };
}

export function Note({ tone = 'info', children }: { tone?: 'info' | 'bad' | 'good' | 'warn'; children: ReactNode }) { return <div className={`${s.note} ${tone === 'info' ? '' : s[tone]}`} role={tone === 'bad' ? 'alert' : 'status'}>{children}</div>; }
const ICONS: [RegExp, LucideIcon][] = [[/late|overdue|past|over budget|short|expir/i, AlertTriangle], [/safety|incident|quality|ncr|snag/i, ShieldAlert], [/people|employee|active|present|absent|department|staff|inactive/i, Users], [/leave|day|date|month|week|holiday/i, CalendarDays], [/project|site/i, FolderKanban], [/work done|progress|index|%/i, Gauge], [/stock|item|material|order|deliver/i, Package], [/margin|saving|above/i, TrendingUp]];
const iconFor = (label: string, money?: boolean) => { const I = money ? IndianRupee : ICONS.find(([r]) => r.test(label))?.[1] || ClipboardList; return <I size={17} aria-hidden />; };
export function Kpis({ items }: { items: { label: string; value: string | number; money?: boolean; tone?: 'positive' | 'negative'; meta?: string }[] }) {
  const { money } = useMe(); const shown = items.filter((k) => !k.money || money); if (!shown.length) return null;
  return <div className={s.kpis}>{shown.map((k) => <KpiCard key={k.label} label={k.label} value={k.money ? rupees(k.value) : k.value} meta={k.meta} tone={k.tone} icon={iconFor(k.label, k.money)} />)}</div>;
}

export { DataTable, type Col } from './DataTable';

/** The one pop-up used for every record and every form. The keyboard stays inside and focus returns to where it was.
 *  Once something is typed, a click outside is ignored and Escape asks first, so work is not lost by accident. */
export function Drawer({ title, sub, onClose, footer, children }: { title: string; sub?: ReactNode; onClose: () => void; footer?: ReactNode; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null); const close = useRef(onClose); const id = useId(); const typed = useRef(false);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null; const el = box.current!; const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    (el.querySelector<HTMLElement>('input, select, textarea') || el.querySelector<HTMLElement>('button'))?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); if (!typed.current) close.current(); else void askConfirm('Close without saving?', { action: 'Close', body: 'What you typed will be lost.' }).then((yes) => { if (yes) close.current(); }); }
      if (e.key !== 'Tab') return;
      const f = [...el.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input, select, textarea')]; const a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    const touch = () => { typed.current = true; };
    el.addEventListener('keydown', key); el.addEventListener('input', touch); return () => { el.removeEventListener('keydown', key); el.removeEventListener('input', touch); document.body.style.overflow = prev; before?.focus?.(); };
  }, []);
  return (
    <div className={s.veil} onMouseDown={(e) => { if (e.target === e.currentTarget && !typed.current) onClose(); }}>
      <div className={s.drawer} role="dialog" aria-modal="true" aria-labelledby={id} ref={box}>
        <div className={s.head}><div><h2 id={id}>{title}</h2>{sub}</div><button type="button" className={`${s.btn} ${s.icon}`} onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        <div className={s.body}>{children}</div>
        {footer && <div className={s.foot}>{footer}</div>}
      </div>
    </div>
  );
}

/** A labelled input. The label, hint and field are tied together for screen readers. */
export function Field({ label, hint, wide, children }: { label: string; hint?: ReactNode; wide?: boolean; children: ReactElement<{ id?: string; className?: string; 'aria-describedby'?: string }> }) {
  const id = useId();
  return <div className={`${s.field} ${wide ? s.wide : ''}`}><label htmlFor={id}>{label}</label>{cloneElement(children, { id, className: `${s.input} ${children.props.className || ''}`, 'aria-describedby': hint ? `${id}h` : undefined })}{hint && <span id={`${id}h`} className={s.help}>{hint}</span>}</div>;
}
export function Tabs<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: [T, string][]; label: string }) {
  return <div className={s.tabs} role="group" aria-label={label}>{items.map(([k, t]) => <button key={k} type="button" aria-pressed={k === value} className={`${s.tab} ${k === value ? s.tabOn : ''}`} onClick={() => onChange(k)}>{t}</button>)}</div>;
}
export function Facts({ items }: { items: [string, ReactNode][] }) { return <dl className={s.facts}>{items.filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>; }
