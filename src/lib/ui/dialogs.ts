import { friendlyError } from '@/lib/utils/errors';

/** In-app messages and questions. They replace the browser's own pop-ups, which block the page and cannot be styled. */
export type Tone = 'good' | 'bad' | 'info';
export interface Toast { id: number; tone: Tone; title: string; detail?: string }
export interface Ask { id: number; title: string; body?: string; action: string; danger?: boolean; input?: { label: string; type?: string; min?: number; hint?: string }; done: (v: string | boolean | null) => void }

let toasts: Toast[] = []; let ask: Ask | null = null; let seq = 0; let hosts = 0;
const subs = new Set<() => void>(); const tell = () => subs.forEach((f) => f());
export const store = {
  subscribe: (f: () => void) => { subs.add(f); hosts++; return () => { subs.delete(f); hosts--; }; },
  toasts: () => toasts, ask: () => ask,
  close: (id: number) => { toasts = toasts.filter((t) => t.id !== id); tell(); },
  answer: (v: string | boolean | null) => { const a = ask; ask = null; tell(); a?.done(v); },
};
function push(tone: Tone, title: string, detail?: string) {
  const id = ++seq; toasts = [...toasts.slice(-3), { id, tone, title, detail }]; tell();
  if (tone !== 'bad') setTimeout(() => store.close(id), 4500);
}
export const notify = (title: string, tone: Tone = 'good', detail?: string) => push(tone, title, detail);
/** Says what could not be done and why. */
export function showError(e: unknown, title: string) { console.error(title, e); push('bad', title.replace(/[.:]\s*$/, ''), friendlyError(e)); }

export function askConfirm(title: string, o: { body?: string; action?: string; danger?: boolean } = {}): Promise<boolean> {
  if (!hosts) return Promise.resolve(typeof window !== 'undefined' && window.confirm(title));
  return new Promise((done) => { ask?.done(null); ask = { id: ++seq, title, action: 'Continue', ...o, done: (v) => done(v === true) }; tell(); });
}
export function askText(title: string, o: { label: string; type?: string; min?: number; hint?: string; action?: string; body?: string }): Promise<string | null> {
  if (!hosts) return Promise.resolve(null);
  return new Promise((done) => { ask?.done(null); ask = { id: ++seq, title, body: o.body, action: o.action || 'Save', input: o, done: (v) => done(typeof v === 'string' ? v : null) }; tell(); });
}
