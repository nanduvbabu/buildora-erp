'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';
import { store, type Ask, type Toast } from '@/lib/ui/dialogs';
import s from './DialogHost.module.css';

const NONE: Toast[] = [];
export function DialogHost() {
  const toasts = useSyncExternalStore(store.subscribe, store.toasts, () => NONE); const ask = useSyncExternalStore(store.subscribe, store.ask, () => null);
  return <>
    {ask && <Question key={ask.id} ask={ask} />}
    <div className={s.stack} role="region" aria-label="Messages">
      {toasts.map((t) => <div key={t.id} className={`${s.toast} ${s[t.tone]}`} role={t.tone === 'bad' ? 'alert' : 'status'}>
        {t.tone === 'good' ? <CheckCircle2 size={18} aria-hidden /> : t.tone === 'bad' ? <TriangleAlert size={18} aria-hidden /> : <Info size={18} aria-hidden />}
        <div className={s.text}><strong>{t.title}</strong>{t.detail && <span>{t.detail}</span>}</div>
        <button type="button" className={s.x} aria-label="Close message" onClick={() => store.close(t.id)}><X size={16} /></button>
      </div>)}
    </div>
  </>;
}

function Question({ ask }: { ask: Ask }) {
  const ref = useRef<HTMLDialogElement>(null); const [v, setV] = useState(''); const [bad, setBad] = useState('');
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal?.(); }, []);
  const send = (e: React.FormEvent) => { e.preventDefault(); if (ask.input) { if (v.length < (ask.input.min || 1)) return setBad(ask.input.min ? `Use at least ${ask.input.min} characters.` : 'This cannot be empty.'); store.answer(v); } else store.answer(true); };
  return <dialog ref={ref} className={s.dialog} aria-labelledby="ask-title" onCancel={(e) => { e.preventDefault(); store.answer(null); }} onClick={(e) => { if (e.target === ref.current) store.answer(null); }}>
    <form onSubmit={send} className={s.form}>
      <h2 id="ask-title">{ask.title}</h2>{ask.body && <p>{ask.body}</p>}
      {ask.input && <div className={s.field}><label htmlFor="ask-input">{ask.input.label}</label><input id="ask-input" autoFocus type={ask.input.type || 'text'} autoComplete={ask.input.type === 'password' ? 'new-password' : 'off'} value={v} onChange={(e) => { setV(e.target.value); setBad(''); }} aria-invalid={!!bad} aria-describedby="ask-hint" /><small id="ask-hint" className={bad ? s.badText : ''}>{bad || ask.input.hint}</small></div>}
      <div className={s.row}><button type="button" className={s.cancel} autoFocus={!!ask.danger} onClick={() => store.answer(null)}>Cancel</button><button type="submit" className={`${s.go} ${ask.danger ? s.danger : ''}`}>{ask.action}</button></div>
    </form>
  </dialog>;
}
