'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { MapPin, Plus } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { createProject } from '@/lib/services/projectService';
import { nextDocNumber } from '@/lib/services/taxAndApprovalService';
import { friendlyError } from '@/lib/utils/errors';
import { notify } from '@/lib/ui/dialogs';
import { useOpenNew } from '@/lib/ui/useOpenNew';
import { ProjectForm, projectBody, projectValues, type ProjectValues } from '@/features/ProjectForm';
import { exportToCSV } from '@/lib/utils/csvExport';
import { roleIn } from '@/lib/utils/roles';
import { useRows, type Row } from '@/features/data';
import { daysBetween, n, today } from '@/features/calc';
import { DataTable, Kpis, Note, rupees, showDate, Tabs, useMe } from '@/features/ui';
import { shortRupees } from '@/components/charts';
import s from '@/features/features.module.css';

export default function ProjectsPage() {
  const me = useMe(); const router = useRouter(); const [adding, setAdding] = useState(false); const canAdd = roleIn(me.role, 'PROJECT_MANAGER', 'DIRECTOR', 'MD'); useOpenNew(() => setAdding(true), canAdd);
  const create = async (v: ProjectValues, clientName?: string) => {
    try {
      const project_code = await nextDocNumber('projects', 'PRJ');
      const made = await createProject({ ...projectBody(v, clientName, me.money), project_code, client_id: v.client_id || null });
      notify(`${project_code} created`); setAdding(false); router.push(made?.id ? `/projects/${made.id}` : '/projects');
    } catch (e) { throw new Error(friendlyError(e)); }
  };
  const [cards, setCards] = useState(() => { try { return localStorage.getItem('buildora.projects') === 'cards'; } catch { return false; } });
  const data = useRows({ table: 'projects', select: '*, employees(name), clients(name)', order: 'created_at' });
  const margin = useRows({ table: 'v_project_margin', skip: !me.money });
  const money = useMemo(() => new Map(margin.rows.map((r) => [r.project_id, r])), [margin.rows]);
  const client = (p: Record<string, unknown>) => (p.clients as { name: string } | null)?.name || (p.client as string) || 'No client yet';
  const late = (p: Record<string, unknown>) => !!p.end_date && p.status !== 'Completed' && String(p.end_date) < today();
  const planned = (p: Record<string, unknown>) => { if (!p.start_date || !p.end_date) return null; const all = daysBetween(String(p.start_date), String(p.end_date)); return all > 0 ? Math.min(100, Math.max(0, Math.round(daysBetween(String(p.start_date), today()) / all * 100))) : null; };
  const choose = <Tabs label="Show projects as" value={cards ? 'cards' : 'list'} onChange={(v) => { setCards(v === 'cards'); try { localStorage.setItem('buildora.projects', v); } catch { /* not kept */ } }} items={[['list', 'List'], ['cards', 'Cards']]} />;
  const open = data.rows.filter((p) => p.status !== 'Completed');
  return (
    <div className={s.page}>
      <PageHeader group="Projects" crumb="All projects" title="Projects" help="Every site, how far it is, and what it has cost." actions={canAdd && <button type="button" className={`${s.btn} ${s.main}`} onClick={() => setAdding(true)}><Plus size={16} aria-hidden /> New project</button>} />
      {adding && <ProjectForm title="New project" start={projectValues()} action="Create project" onSave={create} onCancel={() => setAdding(false)} />}
      {(data.error || margin.error) && <Note tone="bad">{data.error || margin.error}</Note>}
      {!data.loading && <Kpis items={[{ label: 'Open projects', value: open.length, meta: `${data.rows.length - open.length} completed` }, { label: 'Past their end date', value: data.rows.filter(late).length, tone: 'negative' }, { label: 'Contract value, open', value: open.reduce((a, p) => a + n(p.contract_value), 0), money: true }, { label: 'Cost so far, all projects', value: margin.rows.reduce((a, r) => a + n(r.total_actual_cost), 0), money: true }]} />}
      {!cards ? <DataTable label="Projects" loading={data.loading} rows={data.rows} onOpen={(p) => router.push(`/projects/${p.id}`)} empty="No projects yet, or you are not on a project team."
        tools={(shown) => <>{choose}<button type="button" className={s.btn} disabled={!shown.length} onClick={() => exportToCSV('projects', ['Code', 'Project', 'Client', 'Status', 'Manager', 'Start', 'End', 'Progress %', ...(me.money ? ['Contract value', 'Budget', 'Cost so far'] : [])], shown.map((p) => [p.project_code || '', p.name, client(p), p.status, p.employees?.name || '', p.start_date || '', p.end_date || '', n(p.completion_pct), ...(me.money ? [n(p.contract_value), n(p.budget), n(money.get(p.id)?.total_actual_cost)] : [])]))}>Export CSV</button></>}
        cols={[{ label: 'Project', cell: (p) => <>{p.name}<br /><small className={s.muted}>{p.project_code}</small></> }, { label: 'Client', cell: (p) => client(p) }, { label: 'Location', cell: (p) => p.location || '–' }, { label: 'Manager', cell: (p) => p.employees?.name || 'Not set' }, { label: 'Work done', right: true, cell: (p) => `${n(p.completion_pct)}%` }, ...(me.money ? [{ label: 'Cost', right: true, cell: (p: Row) => rupees(money.get(p.id)?.total_actual_cost) }, { label: 'Budget', right: true, cell: (p: Row) => rupees(p.budget) }] : []), { label: 'Ends', cell: (p) => <>{showDate(p.end_date)}{late(p) && <> <StatusBadge status="Late" variant="danger" /></>}</> }, { label: 'Status', cell: (p) => <StatusBadge status={p.status} /> }]} />
        : data.loading ? <p className={s.muted} role="status">Loading…</p> : !data.rows.length ? <div className={s.wrap}><div className={s.empty}>No projects yet, or you are not on a project team.</div></div> : (<><div className={s.bar}><span className={s.count}>{data.rows.length} projects</span>{choose}</div>
        <div className={s.projGrid}>{data.rows.map((p) => { const done = n(p.completion_pct); const due = planned(p); const cost = n(money.get(p.id)?.total_actual_cost); const budget = n(p.budget); return (
          <Link key={p.id} href={`/projects/${p.id}`} className={s.proj}>
            <div className={s.split}><div><span className={s.muted}>{p.project_code}</span><h2>{p.name}</h2></div><StatusBadge status={p.status} /></div>
            <p className={s.muted}>{client(p)}{p.location && <><br /><MapPin size={12} aria-hidden /> {p.location}</>}</p>
            <div className={s.meter}><div className={s.split}><span>Work done</span><b>{done}%{due !== null && p.status !== 'Completed' && <small> (time used {due}%)</small>}</b></div><div className={s.bar2}><i style={{ width: `${done}%` }} />{due !== null && p.status !== 'Completed' && <u style={{ left: `calc(${due}% - 1px)` }} />}</div></div>
            {me.money && <div className={s.meter}><div className={s.split}><span>Cost</span><b title={`${rupees(cost)} of ${rupees(budget)}`}>{shortRupees(cost)}{budget > 0 && <small> of {shortRupees(budget)}{cost > budget ? ' (over)' : ''}</small>}</b></div><div className={s.bar2}><i data-tone={budget > 0 && cost > budget ? 'bad' : undefined} style={{ width: `${budget > 0 ? Math.min(100, cost / budget * 100) : 0}%` }} /></div></div>}
            <div className={`${s.split} ${s.muted}`}><span>{p.employees?.name || 'No manager yet'}</span><span>{late(p) ? <StatusBadge status={`Due ${showDate(p.end_date)}`} variant="danger" /> : p.end_date ? `Due ${showDate(p.end_date)}` : 'No end date'}</span></div>
          </Link>); })}</div></>)}
    </div>
  );
}
