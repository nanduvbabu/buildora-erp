import { useSyncExternalStore } from 'react';

const watch = (f: () => void) => { const o = new MutationObserver(f); o.observe(document.documentElement, { attributeFilter: ['data-theme'] }); return () => o.disconnect(); };
export function setTheme(t: 'light' | 'dark') { document.documentElement.dataset.theme = t; try { localStorage.setItem('buildora.theme', t); } catch { /* private window: the choice lasts until the tab closes */ } }
/** The theme in use, kept in step everywhere it is shown. */
export const useTheme = () => useSyncExternalStore(watch, () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'), () => 'light');
