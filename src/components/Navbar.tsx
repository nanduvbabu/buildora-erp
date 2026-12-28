'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Bell, ChevronDown, LogOut, Moon, PanelLeft, Plus, Search, Settings2, Sparkles, Sun, UserRound } from 'lucide-react';
import { useAuth } from '@/lib/context/AuthContext';
import { roleLabel } from '@/lib/utils/roles';
import { useAlerts } from '@/features/useAlerts';
import { createsFor } from '@/features/creates';
import { setTheme, useTheme } from '@/lib/ui/theme';
import styles from './Navbar.module.css';

/** A small panel under a button. Closes on Escape, on a click outside and when the page changes. */
function Pop({ label, button, className, children }: { label: string; button: React.ReactNode; className: string; children: React.ReactNode }) {
  const [at, setAt] = useState<string | null>(null); const path = usePathname(); const box = useRef<HTMLDivElement>(null); const btn = useRef<HTMLButtonElement>(null); const open = at === path;
  useEffect(() => {
    if (!open) return; const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setAt(null); }; const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setAt(null); btn.current?.focus(); } };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', key); return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', key); };
  }, [open]);
  return <div className={styles.pop} ref={box}><button ref={btn} type="button" className={className} aria-label={label} aria-expanded={open} onClick={() => setAt(open ? null : path)}>{button}</button>{open && <div className={styles.panel} onClick={(e) => { if ((e.target as HTMLElement).closest('a')) setAt(null); }}>{children}</div>}</div>;
}

export function Navbar({ onMenuClick, away = false }: { onMenuClick?: () => void; away?: boolean }) {
  const { user, logout } = useAuth(); const { rows, urgent, ready } = useAlerts();
  const dark = useTheme() === 'dark'; const adds = createsFor(user?.role || '');

  const name = user?.employees?.name || user?.email?.split('@')[0] || 'User';
  const photo = user?.employees?.avatar_url || user?.avatar_url;
  const face = <span className={styles.avatar}>{photo ? <img src={photo} alt="" /> : name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)}</span>;

  return (
    <header className={styles.navbar} data-app><div className={styles.inner}>
      <button type="button" className={`${styles.icon} ${away ? '' : styles.menu}`} onClick={onMenuClick} aria-label="Open menu" title="Open menu"><PanelLeft size={20} /></button>
      <button type="button" className={styles.search} aria-label="Search" onClick={() => window.dispatchEvent(new Event('buildora:search'))}><Search size={16} aria-hidden /><span>Search projects, people, orders, invoices</span><kbd>/</kbd></button>
      <div className={styles.actions}>
        <Pop className={styles.add} label="Create" button={<><Plus size={17} aria-hidden /><span>Create</span></>}>
          <div className={styles.list}>{adds.map((x) => <Link key={x.href} href={x.href} className={styles.row}><x.icon size={17} aria-hidden /><span>{x.name}<small>{x.about}</small></span></Link>)}</div>
        </Pop>
        <button type="button" role="switch" aria-checked={dark} aria-label="Dark theme" title={dark ? 'Switch to light' : 'Switch to dark'} className={styles.theme} onClick={() => setTheme(dark ? 'light' : 'dark')}><Sun size={14} aria-hidden /><Moon size={14} aria-hidden /><i /></button>
        <button type="button" className={styles.icon} aria-label="Ask the assistant" title="Ask the assistant (Ctrl+K)" onClick={() => window.dispatchEvent(new Event('buildora:assistant'))}><Sparkles size={18} /></button>
        <Pop className={styles.icon} label={rows.length ? `Notifications, ${rows.length} waiting` : 'Notifications'} button={<><Bell size={18} />{rows.length > 0 && <span className={`${styles.badge} ${urgent ? '' : styles.calm}`}>{rows.length > 99 ? '99+' : rows.length}</span>}</>}>
          <div className={styles.head}><strong>Needs attention</strong><Link href="/modules/alerts">See all</Link></div>
          <div className={styles.list}>{!ready ? <p>Checking…</p> : rows.length ? rows.slice(0, 7).map((a) => <Link key={a.kind + a.id} href={a.href} className={styles.alert}><i data-level={a.level} aria-hidden /><span>{a.text}<small>{a.kind}{a.days > 0 ? `, ${a.days} day${a.days > 1 ? 's' : ''}` : ''}{a.level === 2 ? ', urgent' : ''}</small></span></Link>) : <p>Nothing is waiting for you.</p>}</div>
        </Pop>
        <Pop className={styles.profile} label={`Account: ${name}`} button={<>{face}<span className={styles.who}><strong>{name}</strong><span>{roleLabel(user?.role)}</span></span><ChevronDown size={15} aria-hidden /></>}>
          <div className={styles.head}><span className={styles.who} style={{ display: 'grid' }}><strong>{name}</strong><span>{user?.email}</span></span></div>
          <div className={styles.list}>
            <Link href="/profile" className={styles.row}><UserRound size={16} aria-hidden /> My profile</Link>
            <Link href="/settings/preferences" className={styles.row}><Settings2 size={16} aria-hidden /> Preferences</Link>
            <button type="button" className={styles.row} onClick={logout}><LogOut size={16} aria-hidden /> Log out</button>
          </div>
        </Pop>
      </div>
    </div></header>
  );
}
