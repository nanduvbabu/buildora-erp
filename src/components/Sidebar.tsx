'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ChevronDown, Headset, Mail, PanelLeftClose, Phone } from 'lucide-react';
import { useNav } from '@/features/useNav';
import { useSupport } from '@/features/useSupport';
import { useAuth } from '@/lib/context/AuthContext';
import { isAdmin } from '@/features/registry';
import { AppMatix } from './ui/AppMatix';
import { BuildoraLogo } from './ui/BuildoraLogo';
import styles from './Sidebar.module.css';

const KEY = 'buildora.nav';
const saved = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };

function Help({ onClose }: { onClose: () => void }) {
  const { email, phone, ready } = useSupport(); const { user } = useAuth(); const admin = isAdmin(user?.role || '');
  return <div className={styles.help}><strong><Headset size={16} aria-hidden /> Customer support</strong>
    {email && <a href={`mailto:${email}`}><Mail size={14} aria-hidden /><span>{email}</span></a>}{phone && <a href={`tel:${phone.replace(/[^+\d]/g, '')}`}><Phone size={14} aria-hidden /><span>{phone}</span></a>}
    {ready && !email && !phone && (admin ? <Link href="/settings" onClick={onClose}><span>Add support email and phone</span></Link> : <p>Ask your administrator for help.</p>)}</div>;
}

export function Sidebar({ isOpen = false, away = false, onClose = () => {}, onFold = onClose }: { isOpen?: boolean; away?: boolean; onClose?: () => void; onFold?: () => void }) {
  const pathname = usePathname() || '/';
  const groups = useNav();
  const [shut, setShut] = useState<Record<string, boolean>>({});
  useEffect(() => { queueMicrotask(() => setShut(saved())); }, []);
  // The longest matching address wins, so /tasks/board does not also light up /tasks.
  const here = groups.flatMap((g) => g.items).filter((i) => (i.href === '/' ? pathname === '/' : pathname === i.href || pathname.startsWith(i.href + '/'))).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  const toggle = (t: string, open: boolean) => setShut((p) => { const n = { ...p, [t]: open }; try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* not kept */ } return n; });
  useEffect(() => { if (!isOpen) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, [isOpen, onClose]);

  return (
    <>
      {isOpen && <div className={styles.veil} onClick={onClose} />}
      <aside className={`${styles.sidebar} ${isOpen ? styles.open : ''} ${away ? styles.away : ''}`}>
        <div className={styles.logo}>
          <BuildoraLogo size={32} />
          <div><strong>Buildora ERP</strong><span>by <AppMatix /></span></div>
          <button type="button" className={styles.close} onClick={onFold} aria-label="Close menu" title="Close menu"><PanelLeftClose size={18} /></button>
        </div>
        <nav className={styles.scroll} aria-label="Main menu">
          {groups.map((g) => {
            const current = g.items.some((i) => i.href === here); const open = current || !(shut[g.title] ?? !['Overview', 'Projects', 'Commercial', 'Purchasing & stores'].includes(g.title));
            return (
              <div key={g.title} className={styles.group}>
                <button type="button" className={styles.title} aria-expanded={open} onClick={() => toggle(g.title, open)}>{g.title}<ChevronDown size={14} aria-hidden className={open ? styles.up : ''} /></button>
                {open && g.items.map((i) => (
                  <Link key={i.href} href={i.href} onClick={onClose} aria-current={i.href === here ? 'page' : undefined} className={`${styles.item} ${i.href === here ? styles.active : ''}`}>
                    <i.icon size={17} strokeWidth={1.8} aria-hidden /><span>{i.name}</span>
                  </Link>
                ))}
              </div>
            );
          })}
        </nav>
        <Help onClose={onClose} />
      </aside>
    </>
  );
}
