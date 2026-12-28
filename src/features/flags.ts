'use client';
// Feature switches live in company_settings as feature.<id> = on | off, so no database change is needed.
import { useSyncExternalStore } from 'react';
import { supabase } from '@/lib/supabase/client';
import { saveCompanySettings } from '@/lib/services/settingsService';
import { CORE } from './registry';

export interface FlagState { ready: boolean; on: ReadonlySet<string>; failed: boolean }

const START: FlagState = { ready: false, on: new Set(CORE), failed: false };
let state = START;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const set = (next: FlagState) => { state = next; listeners.forEach((f) => f()); };

/** Core pages are always there. Everything else follows its switch. */
export function parseFlags(rows: { key: string; value: string }[]): Pick<FlagState, 'on'> {
  const on = new Set<string>(CORE);
  for (const { key, value } of rows) if (key.startsWith('feature.') && value === 'on') on.add(key.slice(8));
  return { on };
}

export function loadFlags(force = false): Promise<void> {
  if (loading && !force) return loading;
  loading = (async () => {
    const { data, error } = await supabase.from('company_settings').select('key, value').like('key', 'feature.%');
    // If the switches cannot be read, only the core pages are shown.
    if (error) { loading = null; set({ ...START, ready: true, failed: true }); return; }
    set({ ready: true, failed: false, ...parseFlags(data || []) });
  })();
  return loading;
}

export async function setFeature(id: string, on: boolean) { await saveCompanySettings({ [`feature.${id}`]: on ? 'on' : 'off' }); await loadFlags(true); }
export async function setFeatures(ids: string[], on: boolean) { await saveCompanySettings(Object.fromEntries(ids.map((i) => [`feature.${i}`, on ? 'on' : 'off']))); await loadFlags(true); }

const subscribe = (f: () => void) => { listeners.add(f); if (!loading) void loadFlags(); return () => { listeners.delete(f); }; };
export const useFeatures = () => useSyncExternalStore(subscribe, () => state, () => START);
