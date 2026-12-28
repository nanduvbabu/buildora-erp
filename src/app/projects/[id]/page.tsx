'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { ChartCard, Lines, RankBars, shortRupees } from '@/components/charts';
import { deleteProject, updateProject } from '@/lib/services/projectService';
import { friendlyError } from '@/lib/utils/errors';
import { roleIn, roleLabel } from '@/lib/utils/roles';
import { askConfirm, notify, showError } from '@/lib/ui/dialogs';
import { useRows } from '@/features/data';
import { daysBetween, n, today } from '@/features/calc';
import { ProjectForm, projectBody, projectValues, type ProjectValues } from '@/features/ProjectForm';
import { DataTable, Facts, Kpis, Note, rupees, showDate, Tabs, useMe } from '@/features/ui';
import s from '@/features/features.module.css';

type Tab = 'overview' | 'money' | 'tasks' | 'dates' | 'site' | 'team';

export default function ProjectDetailsPage() {
  const { id } = useParams<{ id: string }>(); const router = useRouter(); const me = useMe();
  const [tab, setTab] = useState<Tab>('overview'); const [editing, setEditing] = useState(false); const eq = { project_id: id }; const no = !me.money;
  const project = useRows({ table: 'projects', select: '*, employees(name), clients(name)', eq: { id } });
  const tasks = useRows({ table: 'tasks', select: '*, employees(name)', eq, order: 'due_date', asc: true }); const dates = useRows({ table: 'project_milestones', eq, order: 'target_date', asc: true });
  const reports = useRows({ table: 'site_reports', select: '*, employees(name)', eq, order: 'report_date', limit: 30 }); const incidents = useRows({ table: 'safety_incidents', eq, order: 'incident_date' }); const team = useRows({ table: 'project_members', eq }); const users = useRows({ table: 'app_users', select: 'auth_id, email, role, employees(name)' });
  const margin = useRows({ table: 'v_project_margin', eq, skip: no }); const cost = useRows({ table: 'v_cost_vs_budget', eq, order: 'cost_code', asc: true, skip: no }); const bills = useRows({ table: 'v_receivables_aging', eq, order: 'due_date', skip: no }); const flow = useRows({ table: 'v_monthly_money', eq, order: 'month', asc: true, skip: no });
  const p = project.rows[0]; const canEdit = roleIn(me.role, 'PROJECT_MANAGER', 'DIRECTOR', 'MD');
  if (project.loading) return <p className={s.muted} role="status">Loading project…</p>;
  if (!p) return <div className={s.page}><PageHeader group="Projects" title="Project not found" /><Note tone={project.error ? 'bad' : 'info'}>{project.error || 'It may have been deleted, or you are not on its team.'} <Link className={s.link} href="/projects">Back to projects</Link></Note></div>;

  const done = tasks.rows.filter((t) => t.status === 'Completed').length; const lateTasks = tasks.rows.filter((t) => t.status !== 'Completed' && t.due_date && t.due_date < today()); const m = margin.rows[0] || {}; const spent = n(m.total_actual_cost); const budget = n(p.budget);
  const span = p.start_date && p.end_date ? daysBetween(p.start_date, p.end_date) : 0; const used = span > 0 ? Math.min(100, Math.max(0, Math.round(daysBetween(p.start_date, today()) / span * 100))) : null; const left = p.end_date ? daysBetween(today(), p.end_date) : null;
  const forecast = cost.rows.reduce((a, r) => a + n(r.forecast_amount), 0); const lineBudget = cost.rows.reduce((a, r) => a + n(r.budget_amount), 0);
  let b = 0, c = 0; const curve = flow.rows.map((r) => ({ label: new Date(`${r.month}T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }), billed: (b += n(r.billed)), cost: (c += n(r.cost)) }));
  const save = async (v: ProjectValues, clientName?: string) => { try { await updateProject(id, projectBody(v, clientName, me.money)); } catch (e) { throw new Error(friendlyError(e)); } notify('Project saved'); setEditing(false); await project.reload(); };
  const remove = async () => { if (!(await askConfirm(`Delete “${p.name}”?`, { action: 'Delete project', danger: true, body: 'Its tasks, reports and drafts are deleted too. This cannot be undone. To keep the history, set the status to Completed instead.' }))) return; try { await deleteProject(id); notify('Project deleted'); router.push('/projects'); } catch (e) { showError(e, 'The project was not deleted'); } };
  const person = (uid: string) => users.rows.find((u) => u.auth_id === uid);

  return (
    <div className={s.page}>
      <PageHeader group="Projects" title={p.name} subtitle={[p.project_code, p.clients?.name || p.client, p.location].filter(Boolean).join(', ') || undefined} actions={<>
        <StatusBadge status={p.status} />{me.admin && <button type="button" className={`${s.btn} ${s.danger}`} onClick={() => void remove()}>Delete</button>}{canEdit && <button type="button" className={`${s.btn} ${s.main}`} onClick={() => setEditing(true)}>Edit project</button>}</>} />
      {editing && <ProjectForm title="Edit project" start={projectValues(p)} action="Save changes" onSave={save} onCancel={() => setEditing(false)} taskHint={tasks.rows.length ? `${done} of ${tasks.rows.length} tasks are done (${Math.round(done / tasks.rows.length * 100)}%)` : undefined} />}
        <Kpis items={[{ label: 'Work done', value: `${n(p.completion_pct)}%`, meta: used === null ? undefined : `${used}% of the time is used`, tone: used !== null && used > n(p.completion_pct) + 5 && p.status !== 'Completed' ? 'negative' : 'positive' }, { label: 'Days left', value: left === null ? 'No end date' : p.status === 'Completed' ? 'Finished' : left < 0 ? `${-left} late` : left, meta: p.end_date ? `Ends ${showDate(p.end_date)}` : undefined, tone: left !== null && left < 0 && p.status !== 'Completed' ? 'negative' : undefined }, { label: 'Cost so far', value: spent, money: true, meta: budget ? `${Math.round(spent / budget * 100)}% of the ${shortRupees(budget)} budget` : 'No budget set', tone: budget && spent > budget ? 'negative' : undefined }, { label: 'Billed to client', value: n(m.total_billed), money: true, meta: n(p.contract_value) ? `${Math.round(n(m.total_billed) / n(p.contract_value) * 100)}% of the contract` : undefined }]} />
        <Tabs<Tab> label="Project sections" value={tab} onChange={setTab} items={[['overview', 'Overview'], ...(me.money ? [['money', 'Money'] as [Tab, string]] : []), ['tasks', `Tasks (${tasks.rows.length})`], ['dates', 'Milestones'], ['site', 'Site'], ['team', 'Team']]} />
        {tab === 'overview' && <>
          {lateTasks.length > 0 && <Note tone="warn">{lateTasks.length} {lateTasks.length === 1 ? 'task is' : 'tasks are'} past the due date. <button type="button" className={s.link} onClick={() => setTab('tasks')}>See tasks</button></Note>}
          {me.money && lineBudget > 0 && forecast > lineBudget && <Note tone="bad">Costs are heading {rupees(forecast - lineBudget)} over the budget. <button type="button" className={s.link} onClick={() => setTab('money')}>See cost codes</button></Note>}
          <div className={s.two}>
            <section className={s.panel}><h2 className={s.h3}>About this project</h2><Facts items={[['Client', p.clients?.name || p.client || 'Not set'], ['Project manager', p.employees?.name || 'Not set'], ['Location', p.location], ['Dates', `${showDate(p.start_date)} to ${showDate(p.end_date)}`], ['Contract value', me.money && n(p.contract_value) ? rupees(p.contract_value) : null], ['Retention', me.money ? `${n(p.retention_pct)}%` : null]]} />{p.description && <p className={s.muted}>{p.description}</p>}</section>
            {me.money ? <ChartCard title="Billed and spent" note="Running totals before GST. When the cost line is above the billed line, you have spent more than you billed." totals="last" brief={shortRupees} series={[{ key: 'billed', label: 'Billed' }, { key: 'cost', label: 'Cost', slot: 2 }]} data={curve} format={rupees} empty="Posted bills and costs appear here."><Lines name="Billed and spent over time" data={curve} series={[{ key: 'billed', label: 'Billed' }, { key: 'cost', label: 'Cost', slot: 2 }]} format={rupees} axis={shortRupees} height={210} /></ChartCard>
              : <section className={s.panel}><h2 className={s.h3}>Latest site report</h2>{reports.rows[0] ? <Facts items={[['Date', showDate(reports.rows[0].report_date)], ['Work done', reports.rows[0].work_completed], ['Problems', reports.rows[0].issues_faced || 'None']]} /> : <p className={s.muted}>No reports yet.</p>}</section>}
          </div></>}
        {tab === 'money' && me.money && <>
          <Kpis items={[{ label: 'Contract value', value: n(p.contract_value), money: true }, { label: 'Received', value: n(m.total_received), money: true }, { label: 'Still to receive', value: bills.rows.reduce((a, r) => a + n(r.balance_due), 0), money: true }, { label: 'Retention held', value: n(m.retention_held), money: true }]} />
          <div className={s.two}>
            <ChartCard legend={false} title="Largest cost codes" note="Expected cost. The upright mark is the budget." series={[{ key: 'value', label: 'Expected' }, { key: 'budget', label: 'Budget' }]} data={[...cost.rows].sort((x, y) => n(y.forecast_amount) - n(x.forecast_amount)).slice(0, 7).map((r) => ({ label: r.cost_code_name, value: n(r.forecast_amount), budget: n(r.budget_amount) }))} format={rupees} action={<Link href="/cost-control">All cost codes</Link>} empty="Set a budget from the BOQ page to compare costs.">
              <RankBars name="Largest cost codes" format={shortRupees} target={{ key: 'budget', label: 'Budget' }} data={[...cost.rows].sort((x, y) => n(y.forecast_amount) - n(x.forecast_amount)).slice(0, 7).map((r) => ({ label: r.cost_code_name, value: n(r.forecast_amount), budget: n(r.budget_amount) }))} /></ChartCard>
            <section className={s.panel}><div className={s.split}><h2 className={s.h3}>Bills to the client</h2><Link className={s.link} href="/billing">Open billing</Link></div><DataTable label="Client bills" rows={bills.rows.map((r) => ({ ...r, id: r.invoice_id }))} empty="No posted bills yet." cols={[{ label: 'Bill', cell: (r) => r.invoice_number }, { label: 'Due', cell: (r) => showDate(r.due_date) }, { label: 'To receive', right: true, cell: (r) => rupees(r.balance_due) }, { label: 'Status', cell: (r) => (n(r.balance_due) <= 0.5 ? <StatusBadge status="Paid" /> : n(r.days_overdue) > 0 ? <StatusBadge status={`${r.days_overdue} days late`} variant="danger" /> : <StatusBadge status="Not due" />) }]} /></section>
          </div></>}
        {tab === 'tasks' && <><div className={s.group}><Link className={s.btn} href="/tasks">Open all tasks</Link></div><DataTable label="Tasks" rows={tasks.rows} empty="No tasks for this project yet." cols={[{ label: 'Task', cell: (r) => r.title }, { label: 'Assigned to', cell: (r) => r.employees?.name || 'Not assigned' }, { label: 'Priority', cell: (r) => <StatusBadge status={r.priority} /> }, { label: 'Due', cell: (r) => showDate(r.due_date) }, { label: 'Status', cell: (r) => <StatusBadge status={lateTasks.includes(r) ? 'Late' : r.status} variant={lateTasks.includes(r) ? 'danger' : undefined} /> }]} /></>}
        {tab === 'dates' && <><div className={s.group}><Link className={s.btn} href="/modules/schedule">Open the schedule</Link></div><DataTable label="Milestones" rows={dates.rows} empty="No milestones yet. Add them in the schedule." cols={[{ label: 'Milestone', cell: (r) => r.title }, { label: 'Planned', cell: (r) => showDate(r.target_date) }, { label: 'Reached', cell: (r) => showDate(r.actual_date) }, { label: 'Status', cell: (r) => <StatusBadge status={r.status !== 'achieved' && r.target_date < today() ? 'Late' : r.status} variant={r.status !== 'achieved' && r.target_date < today() ? 'danger' : undefined} /> }]} /></>}
        {tab === 'site' && <><div className={s.split}><h2 className={s.h3}>Daily reports</h2><Link className={s.link} href="/reports/site">All reports</Link></div><DataTable label="Daily reports" rows={reports.rows} empty="No daily reports yet." cols={[{ label: 'Date', cell: (r) => showDate(r.report_date) }, { label: 'Work done', cell: (r) => r.work_completed }, { label: 'Problems', cell: (r) => r.issues_faced || 'None' }, { label: 'By', cell: (r) => r.employees?.name || 'Not set' }]} />
          <div className={s.split}><h2 className={s.h3}>Safety incidents</h2><Link className={s.link} href="/safety">All incidents</Link></div><DataTable label="Safety incidents" rows={incidents.rows} empty="No incidents reported." cols={[{ label: 'Date', cell: (r) => showDate(r.incident_date) }, { label: 'What happened', cell: (r) => r.description }, { label: 'Severity', cell: (r) => <StatusBadge status={r.severity} /> }, { label: 'Status', cell: (r) => <StatusBadge status={r.status} /> }]} /></>}
        {tab === 'team' && <>{canEdit && <div className={s.group}><Link className={s.btn} href="/modules/team">Change the team</Link></div>}<DataTable label="Team" rows={team.rows} empty="Nobody is on this team yet." cols={[{ label: 'Person', cell: (r) => { const u = person(r.user_id); return u?.employees?.name || u?.email || 'Name not visible to you'; } }, { label: 'Role in the company', cell: (r) => roleLabel(person(r.user_id)?.role) }, { label: 'Role on this project', cell: (r) => roleLabel(r.role) }, { label: 'Added', cell: (r) => showDate(r.created_at) }]} /></>}
    </div>
  );
}
