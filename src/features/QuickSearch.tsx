'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { useNav } from './useNav';
import { useMe } from './ui';
import type { Row } from './data';
import s from './features.module.css';

interface Hit { name: string; kind: string; href: string }
const SOURCES: { table: string; col: string; kind: string; href: (r: Row) => string; money?: boolean }[] = [{ table: 'projects', col: 'name', kind: 'Project', href: (r) => `/projects/${r.id}` }, { table: 'employees', col: 'name', kind: 'Person', href: (r) => `/employees/${r.id}` }, { table: 'vendors', col: 'name', kind: 'Vendor', href: () => '/vendors' }, { table: 'contractors', col: 'name', kind: 'Contractor', href: () => '/contractors' }, { table: 'materials', col: 'item_name', kind: 'Material', href: () => '/materials' }, { table: 'clients', col: 'name', kind: 'Client', href: () => '/clients' }, { table: 'tasks', col: 'title', kind: 'Task', href: () => '/tasks' }, { table: 'boq_items', col: 'description', kind: 'BOQ item', href: () => '/boq' }, { table: 'purchase_orders', col: 'po_number', kind: 'Order', href: () => '/procurement' }, { table: 'client_invoices', col: 'invoice_number', kind: 'Invoice', href: () => '/billing', money: true }];

export function QuickSearch() {
  const [open, setOpen] = useState(false); const [q, setQ] = useState(''); const [found, setFound] = useState<{ q: string; hits: Hit[] }>({ q: '', hits: [] }); const [at, setAt] = useState(0); const router = useRouter(); const nav = useNav(); const { money } = useMe(); const box = useRef<HTMLInputElement>(null); const back = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const show = () => { back.current = document.activeElement as HTMLElement; setOpen(true); };
    const key = (e: KeyboardEvent) => { const t = e.target as HTMLElement; if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !t.isContentEditable) { e.preventDefault(); show(); } };
    window.addEventListener('buildora:search', show); document.addEventListener('keydown', key); return () => { window.removeEventListener('buildora:search', show); document.removeEventListener('keydown', key); };
  }, []);
  useEffect(() => { if (open) box.current?.focus(); }, [open]);
  const term = q.trim();
  useEffect(() => {
    if (!open || term.length < 2) return; let live = true; const t = setTimeout(async () => { const like = `%${term.replace(/[%_\\]/g, '\\$&')}%`; const sets = await Promise.all(SOURCES.filter((x) => !x.money || money).map(async (x) => { const { data } = await supabase.from(x.table).select(`id, ${x.col}`).ilike(x.col, like).limit(5); return ((data || []) as unknown as Row[]).map((r) => ({ name: String(r[x.col]), kind: x.kind, href: x.href(r) })); })); if (live) { setFound({ q: term, hits: sets.flat() }); setAt(0); } }, 180); return () => { live = false; clearTimeout(t); };
  }, [term, open, money]);
  const pages = useMemo<(Hit & { words: string })[]>(() => [...nav.flatMap((g) => g.items.map((i) => ({ name: i.name, kind: g.title, href: i.href, words: `${i.name} ${i.words || ''}`.toLowerCase() }))), { name: 'My profile', kind: 'Account', href: '/profile', words: 'my profile password' }], [nav]);
  if (!open) return null; const hits = [...pages.filter((p) => p.words.includes(term.toLowerCase())).slice(0, term ? 6 : 8), ...(term.length > 1 && found.q === term ? found.hits : [])]; const i = Math.min(at, Math.max(0, hits.length - 1));
  const close = () => { setOpen(false); setQ(''); setAt(0); back.current?.focus(); }; const go = (h?: Hit) => { if (!h) return; close(); router.push(h.href); };
  return <div className={s.veil} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}><div className={s.palette} role="dialog" aria-modal="true" aria-label="Search">
    <input ref={box} value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} placeholder="Search projects, people, vendors, orders…" aria-label="Search" role="combobox" aria-expanded="true" aria-controls="qs-hits" aria-activedescendant={hits.length ? `qs-${i}` : undefined}
      onKeyDown={(e) => { if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); close(); } else if (e.key === 'ArrowDown') { e.preventDefault(); setAt((i + 1) % Math.max(1, hits.length)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((i - 1 + hits.length) % Math.max(1, hits.length)); } else if (e.key === 'Enter') { e.preventDefault(); go(hits[i]); } }} />
    <div className={s.hits} id="qs-hits" role="listbox" aria-label="Results">{hits.map((h, k) => <button key={`${h.kind}${h.href}${h.name}${k}`} id={`qs-${k}`} type="button" role="option" aria-selected={k === i} tabIndex={-1} className={`${s.hit} ${k === i ? s.hitOn : ''}`} onMouseMove={() => setAt(k)} onClick={() => go(h)}><span>{h.name}</span><span>{h.kind}</span></button>)}{!hits.length && <p className={s.empty}>{term.length > 1 && found.q !== term ? 'Searching…' : `Nothing found for “${term}”.`}</p>}</div></div></div>;
}
