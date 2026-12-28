'use client';
import { ModulePage } from './ModulePage';
import { RECORDS } from './records';
import { usePerm } from './perm';
import { useMe } from './ui';
import s from './features.module.css';

export function RecordPage({ id, eyebrow }: { id: string; eyebrow: string }) {
  const def = RECORDS[id]; const me = useMe(); const p = usePerm(def.perm!);
  return <div className={s.page}><ModulePage def={def} projectId="" canWrite={me.write && p.create} canEdit={me.write && p.edit} canRemove={me.write && p.remove} eyebrow={eyebrow} /></div>;
}
