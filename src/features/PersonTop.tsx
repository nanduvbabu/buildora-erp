import type { ReactNode } from 'react';
import { StatusBadge } from '@/components/ui/StatusBadge';
import css from './PersonTop.module.css';

/** The heading of a person's page: photo, name, job, and what can be done. Used for "My profile" and for every employee. */
export function PersonTop({ name, sub, badge, tone, photo, camera, actions }: { name: string; sub?: string; badge?: string; tone?: 'info'; photo?: string | null; camera?: ReactNode; actions?: ReactNode }) {
  const initials = name.split(/[\s@.]+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase();
  return (
    <section className={css.top}>
      <div className={css.cover} />
      <div className={css.who}>
        <div className={css.face}>{/* eslint-disable-next-line @next/next/no-img-element -- a small photo from storage */}{photo ? <img src={photo} alt="" /> : initials}{camera && <label className={css.camera} title="Change photo">{camera}</label>}</div>
        <div className={css.name}><h1>{name}</h1>{sub && <p>{sub}</p>}{badge && <StatusBadge status={badge} variant={tone} />}</div>
        {actions && <div className={css.actions}>{actions}</div>}
      </div>
    </section>
  );
}
