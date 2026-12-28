'use client';

import Link from 'next/link';
import { PageHeader } from '@/components/ui/PageHeader';
import { createsFor } from '@/features/creates';
import { useMe } from '@/features/ui';
import s from '@/features/features.module.css';

/** Everything you may add, in one place. Each card opens the form as a pop-up on its own page. */
export default function CreatePage() {
  const { role } = useMe();
  return <div className={s.page}><PageHeader group="Overview" title="Create" help="Choose what you want to add. The form opens as a pop-up." /><div className={s.projGrid}>{createsFor(role).map((x) => <Link key={x.href} href={x.href} className={s.createCard}><span className={s.featIcon}><x.icon size={19} aria-hidden /></span><div><h2>{x.name}</h2><p className={s.muted}>{x.about}</p></div></Link>)}</div></div>;
}
