'use client';

import { useEffect, useId, useState } from 'react';
import { Info } from 'lucide-react';
import styles from './InfoTip.module.css';

/** A small "i" that explains the page or chart on hover, on keyboard focus and on tap. */
export function InfoTip({ text, label = 'About this page' }: { text: string; label?: string }) {
  const id = useId(); const [open, setOpen] = useState(false);
  useEffect(() => { if (!open) return; const shut = () => setOpen(false); const key = (e: KeyboardEvent) => { if (e.key === 'Escape') shut(); }; document.addEventListener('keydown', key); document.addEventListener('pointerdown', shut); return () => { document.removeEventListener('keydown', key); document.removeEventListener('pointerdown', shut); }; }, [open]);
  return <><button type="button" className={styles.btn} aria-label={label} aria-describedby={id} aria-expanded={open} onPointerDown={(e) => e.nativeEvent.stopImmediatePropagation()} onClick={() => setOpen((o) => !o)}><Info size={17} aria-hidden /></button><span role="tooltip" id={id} className={`${styles.tip} ${open ? styles.on : ''}`}>{text}</span></>;
}
