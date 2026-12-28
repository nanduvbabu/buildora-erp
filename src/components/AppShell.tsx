'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Sidebar } from './Sidebar';
import { Navbar } from './Navbar';
import { AIChatWidget } from './ai/AIChatWidget';
import { QuickSearch } from '@/features/QuickSearch';
import { AuthProvider, useAuth } from '@/lib/context/AuthContext';
import { DialogHost } from './ui/DialogHost';
import { AppMatix } from './ui/AppMatix';
import { BuildoraLogo } from './ui/BuildoraLogo';
import styles from './AppShell.module.css';

function AuthenticatedShell({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const [menu, setMenu] = useState(false);
  // On a desktop the sidebar can be put away, and stays that way. On a phone it slides over the page.
  const [away, setAway] = useState(() => { try { return localStorage.getItem('buildora.sidebar') === 'closed'; } catch { return false; } });
  // The page scrolls inside its own frame, so a new page has to start at the top by hand.
  const page = useRef<HTMLElement>(null); const path = usePathname(); useEffect(() => { page.current?.scrollTo(0, 0); }, [path]);
  const closeMenu = useCallback(() => setMenu(false), []);
  const fold = (shut: boolean) => { setAway(shut); try { localStorage.setItem('buildora.sidebar', shut ? 'closed' : 'open'); } catch { /* not kept */ } };
  const phone = () => window.matchMedia('(max-width: 960px)').matches;

  if (loading || !user) return <main className={styles.splash}><BuildoraLogo size={52} /><p role="status">{loading ? 'Opening Buildora…' : 'Taking you to sign in…'}</p></main>;

  return (
    <>
      <a href="#content" className={styles.skip}>Skip to content</a>
      <Sidebar isOpen={menu} away={away} onClose={closeMenu} onFold={() => (phone() ? closeMenu() : fold(true))} />
      <div className={`${styles.mainWrapper} ${away ? styles.wide : ''}`}>
        <Navbar away={away} onMenuClick={() => (phone() ? setMenu((m) => !m) : fold(!away))} />
        <main className={styles.mainContent} id="content" ref={page}><div className={styles.inside}><Suspense fallback={<p role="status">Loading…</p>}>{children}</Suspense></div></main>
        <footer className={styles.footer} data-no-print><span>© {new Date().getFullYear()} Buildora ERP</span><span>Powered by <AppMatix /></span></footer>
      </div>
      <AIChatWidget />
      <QuickSearch />
    </>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const isLoginPage = usePathname() === '/login';
  return (
    <AuthProvider>
      {isLoginPage ? <main className={styles.login}>{children}</main> : <AuthenticatedShell>{children}</AuthenticatedShell>}
      <DialogHost />
    </AuthProvider>
  );
}
