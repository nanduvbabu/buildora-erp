'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { AppUser } from '@/lib/services/userService';
import { loginWithEmail } from '@/lib/services/authService';
import { supabase } from '@/lib/supabase/client';

interface AuthContextType {
  user: AppUser | null;
  loading: boolean;
  login: (email: string, password?: string, options?: LoginOptions) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

export interface LoginOptions {
  /** Runs after credentials are verified and before redirecting (e.g. a short exit animation). */
  beforeRedirect?: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/** Only a copy for a quick first paint. The session and the database decide who the person is. */
const KEY = 'buildora_auth_user';
const remember = (u: AppUser | null) => { try { if (u) localStorage.setItem(KEY, JSON.stringify(u)); else localStorage.removeItem(KEY); localStorage.removeItem('sandune_auth_user'); } catch { /* storage is blocked */ } };
const recall = (): AppUser | null => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };

/** The person behind the current session: a user, null when signed out or suspended, or undefined when the answer is unknown (offline). */
async function whoAmI(): Promise<AppUser | null | undefined> {
  const { data: { session }, error: sErr } = await supabase.auth.getSession();
  if (sErr) return undefined;
  if (!session) return null;
  const { data, error } = await supabase.from('app_users').select('*, employees(*)').eq('auth_id', session.user.id).maybeSingle();
  if (error) return undefined;
  if (!data || (data.status || 'Active') !== 'Active') return null;
  return { ...data, employees: Array.isArray(data.employees) ? data.employees[0] : data.employees } as AppUser;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  const pathname = usePathname();

  const refreshUser = useCallback(async () => {
    const me = await whoAmI().catch(() => undefined);
    if (me === undefined) return;
    setUser(me);
    remember(me);
    if (!me) await supabase.auth.signOut().catch(() => {});
  }, []);

  useEffect(() => {
    let live = true;
    const saved = recall();
    queueMicrotask(() => { if (live && saved) { setUser(saved); setLoading(false); } });
    void refreshUser().finally(() => { if (live) setLoading(false); });
    // Signing out in another tab signs this one out too.
    const { data: sub } = supabase.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT' && live) { setUser(null); remember(null); } }) || {};
    return () => { live = false; sub?.subscription?.unsubscribe(); };
  }, [refreshUser]);

  useEffect(() => {
    if (loading) return;
    const isLoginPage = pathname === '/login';
    if (!user && !isLoginPage) router.replace('/login');
    else if (user && isLoginPage) router.replace('/');
  }, [user, loading, pathname, router]);

  const login = async (email: string, password?: string, options?: LoginOptions) => {
    const appUser = await loginWithEmail(email, password);
    if (options?.beforeRedirect) {
      try {
        await options.beforeRedirect();
      } catch {
        // An animation failing must never block sign-in.
      }
    }
    setUser(appUser);
    remember(appUser);
    router.push('/');
  };

  const logout = async () => {
    setUser(null);
    remember(null);
    await supabase.auth.signOut().catch(() => {});
    // A full load clears everything the last person had on screen.
    window.location.assign('/login');
  };

  return <AuthContext.Provider value={{ user, loading, login, logout, refreshUser }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    if (process.env.NODE_ENV === 'test') {
      return {
        user: { id: 'test-user-id', email: 'admin@buildora.test', role: 'SUPER_ADMIN', status: 'Active', employees: { id: 'test-emp-id', name: 'Test Admin' } },
        loading: false,
        login: async () => {},
        logout: () => {},
        refreshUser: async () => {},
      } as unknown as AuthContextType;
    }
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
