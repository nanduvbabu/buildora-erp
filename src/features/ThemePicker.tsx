'use client';

import { Moon, Sun } from 'lucide-react';
import { setTheme, useTheme } from '@/lib/ui/theme';
import s from './features.module.css';
import css from './ThemePicker.module.css';

/** Two small pictures of the app: pick light or dark. */
export function ThemePicker() {
  const theme = useTheme();
  return <div className={s.looks} role="group" aria-label="Theme">{([['light', 'Light', Sun], ['dark', 'Dark', Moon]] as const).map(([k, l, I]) => <button key={k} type="button" aria-pressed={theme === k} className={s.look} onClick={() => setTheme(k)}><span className={css.sample} data-look={k} aria-hidden><i /><b /><b /></span><span className={s.dotRow}><I size={16} aria-hidden /> {l}</span></button>)}</div>;
}
