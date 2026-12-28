'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { addDays, today } from './calc';
import { showDate } from './ui';
import s from './features.module.css';

/** The Monday of the week that holds this day. */
export const mondayOf = (day: string) => addDays(day, -((new Date(`${day}T00:00:00`).getDay() + 6) % 7));
export const weekOf = (monday: string) => Array.from({ length: 7 }, (_, i) => addDays(monday, i));
export const dayName = (day: string) => new Date(`${day}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

export function WeekBar({ monday, onChange }: { monday: string; onChange: (monday: string) => void }) {
  return <div className={s.group} role="group" aria-label="Week"><button type="button" className={s.btn} aria-label="Previous week" onClick={() => onChange(addDays(monday, -7))}><ChevronLeft size={16} aria-hidden /></button><strong aria-live="polite">{showDate(monday)} to {showDate(addDays(monday, 6))}</strong><button type="button" className={s.btn} aria-label="Next week" onClick={() => onChange(addDays(monday, 7))}><ChevronRight size={16} aria-hidden /></button>{monday !== mondayOf(today()) && <button type="button" className={s.btn} onClick={() => onChange(mondayOf(today()))}>This week</button>}</div>;
}
