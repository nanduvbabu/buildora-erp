'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Bars, ChartCard, RankBars, Shares, shortRupees } from '@/components/charts';
import { roleIn } from '@/lib/utils/roles';
import { addDays, daysBetween, n, today } from '@/features/calc';
import { useRows, type Row } from '@/features/data';
import { useAlerts } from '@/features/useAlerts';
import { DataTable, Kpis, Note, rupees, showDate, Tabs, useMe } from '@/features/ui';
import s from '@/features/features.module.css';

type View = 'company' | 'sites' | 'finance' | 'people';
const count = (v: unknown) => n(v).toLocaleString('en-IN');
const monthName = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
/** The last 12 months, oldest first, as YYYY-MM. */
const lastMonths = () => { const d = new Date(); return Array.from({ length: 12 }, (_, i) => { const x = new Date(d.getFullYear(), d.getMonth() - 11 + i, 1); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`; }); };
const sum = (rows: Row[], k: string) => rows.reduce((a, r) => a + n(r[k]), 0);
const firstError = (...q: { error: string }[]) => q.find((x) => x.error)?.error;

export default function DashboardPage() {
  const me = useMe(); const hr = roleIn(me.role, 'HR_MANAGER', 'DIRECTOR', 'MD');
  const views: [View, string][] = [...(me.money ? [['company', 'Company'] as [View, string]] : []), ...(roleIn(me.role, 'HR_MANAGER') && !me.money ? [] : [['sites', 'Sites'] as [View, string]]), ...(me.money ? [['finance', 'Finance'] as [View, string]] : []), ...(hr ? [['people', 'People'] as [View, string]] : [])];
  const [picked, setPicked] = useState<View | null>(null); const view = picked || (roleIn(me.role) ? 'company' : roleIn(me.role, 'ACCOUNTS_HEAD') ? 'finance' : roleIn(me.role, 'PROJECT_MANAGER') ? 'sites' : views[0][0]);
  const [project, setProject] = useState(''); const projects = useRows({ table: 'projects', select: '*, clients(name)', order: 'name', asc: true });
  const hour = new Date().getHours(); const name = (me.user?.employees?.name || '').split(' ')[0]; const props = { projects: projects.rows.filter((p) => !project || p.id === project), project };
  return (
    <div className={s.page}>
      <PageHeader subtitle={new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })} title={`Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}${name ? `, ${name}` : ''}`} help="Live figures from your projects, money and people."
        actions={view !== 'people' && projects.rows.length > 1 && <select className={`${s.input} ${s.auto}`} aria-label="Project" value={project} onChange={(e) => setProject(e.target.value)}><option value="">All projects</option>{projects.rows.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>} />
      {views.length > 1 && <Tabs label="Dashboards" value={view} onChange={setPicked} items={views} />}
      {projects.error && <Note tone="bad">{projects.error}</Note>}
      {projects.loading ? <p className={s.muted} role="status">Loading your dashboard…</p> : view === 'company' ? <Company {...props} /> : view === 'sites' ? <Sites {...props} /> : view === 'finance' ? <Finance {...props} /> : <People />}
    </div>
  );
}

function Waiting() {
  const { rows, ready } = useAlerts();
  return <section className={s.panel}><div className={s.split}><h2 className={s.h3}>Waiting for you{ready && rows.length > 0 ? ` (${rows.length})` : ''}</h2><Link href="/modules/alerts" className={s.link}>See all</Link></div>
    {!ready ? <p className={s.muted}>Checking…</p> : !rows.length ? <p className={s.muted}>Nothing is waiting for you.</p> : <ul className={s.todo}>{rows.slice(0, 6).map((r) => <li key={`${r.kind}${r.id}`}><StatusBadge status={r.kind} variant={r.level === 2 ? 'danger' : r.level === 1 ? 'warning' : 'neutral'} /><Link href={r.href}>{r.text}</Link>{r.days > 0 && <small>{r.days} {r.days === 1 ? 'day' : 'days'}</small>}</li>)}</ul>}</section>;
}
interface ViewProps { projects: Row[]; project: string }
function useMoney(project: string) {
  const eq = { project_id: project || undefined }; const margin = useRows({ table: 'v_project_margin', eq }), aging = useRows({ table: 'v_receivables_aging', eq }), flow = useRows({ table: 'v_monthly_money', eq, order: 'month' });
  const months = useMemo(() => lastMonths().map((m) => { const r = flow.rows.filter((x) => String(x.month).startsWith(m)); return { key: m, label: monthName(m), billed: sum(r, 'billed'), received: sum(r, 'received'), cost: sum(r, 'cost') }; }), [flow.rows]);
  const due = aging.rows.filter((r) => n(r.balance_due) > 0.5); const late = due.filter((r) => n(r.days_overdue) > 0);
  const ages = [['Not due yet', 0, 0], ['1 to 30 days late', 1, 30], ['31 to 60 days late', 31, 60], ['Over 60 days late', 61, 1e9]].map(([label, a, b]) => ({ label: label as string, value: sum(due.filter((r) => n(r.days_overdue) >= (a as number) && n(r.days_overdue) <= (b as number)), 'balance_due') }));
  return { margin, aging, flow, months, due, late, ages, error: firstError(margin, aging, flow), loading: margin.loading || aging.loading || flow.loading };
}

function Company({ projects, project }: ViewProps) {
  const m = useMoney(project); const costs = new Map(m.margin.rows.map((r) => [r.project_id, r])); const open = projects.filter((p) => p.status !== 'Completed'); const billed = sum(m.margin.rows, 'total_billed'), cost = sum(m.margin.rows, 'total_actual_cost');
  if (m.loading) return <p className={s.muted} role="status">Loading…</p>;
  const now = today(); const timeUsed = (p: Row) => { if (!p.start_date || !p.end_date) return null; const all = daysBetween(p.start_date, p.end_date); return all > 0 ? Math.min(100, Math.max(0, Math.round(daysBetween(p.start_date, now) / all * 100))) : null; };
  const spend = open.map((p) => ({ label: p.name as string, value: n(costs.get(p.id)?.total_actual_cost), budget: n(p.budget) })).filter((x) => x.value || x.budget).sort((a, b) => b.value - a.value).slice(0, 6);
  const health = (p: Row): [string, 'success' | 'warning' | 'danger'] => { const t = timeUsed(p), c = n(costs.get(p.id)?.total_actual_cost), b = n(p.budget), done = n(p.completion_pct); if ((b && c > b) || (p.end_date && p.end_date < now)) return [b && c > b ? 'Over budget' : 'Past end date', 'danger']; if ((t !== null && t > done + 10) || (b && c / b * 100 > done + 15)) return [t !== null && t > done + 10 ? 'Behind time' : 'Spending fast', 'warning']; return ['On track', 'success']; };
  return <>
    {m.error && <Note tone="bad">{m.error}</Note>}
    <Kpis items={[{ label: 'Open projects', value: open.length, meta: `Contracts worth ${shortRupees(sum(open, 'contract_value'))}` }, { label: 'Billed to clients', value: billed, money: true, meta: 'Before GST' }, { label: billed - cost >= 0 ? 'Billed above cost' : 'Cost above billing', value: Math.abs(billed - cost), money: true, tone: billed - cost >= 0 ? 'positive' : 'negative', meta: billed ? `${Math.round((billed - cost) / billed * 100)}% of billing` : 'Nothing billed yet' }, { label: 'To receive', value: sum(m.due, 'balance_due'), money: true, tone: m.late.length ? 'negative' : undefined, meta: m.late.length ? `${shortRupees(sum(m.late, 'balance_due'))} is late` : 'Nothing is late' }]} />
    <ChartCard title="Money by month" note="What you billed clients, what they paid you, and what the work cost, each month. Bills and costs are before GST." data={m.months} series={[{ key: 'billed', label: 'Billed' }, { key: 'received', label: 'Received', slot: 1 }, { key: 'cost', label: 'Cost', slot: 2 }]} format={rupees} brief={shortRupees} totals="sum" range={{ word: 'months', of: [6, 12] }} empty="Posted bills, receipts and costs appear here.">{(d) => <Bars name="Billed, received and cost by month" data={d} series={[{ key: 'billed', label: 'Billed' }, { key: 'received', label: 'Received', slot: 1 }, { key: 'cost', label: 'Cost', slot: 2 }]} format={rupees} axis={shortRupees} />}</ChartCard>
    <div className={s.two}>
      <ChartCard legend={false} title="Cost against budget" note="What each open project has cost so far. If the bar passes the upright mark, the project is over its budget." data={spend} series={[{ key: 'value', label: 'Cost so far' }, { key: 'budget', label: 'Budget' }]} format={rupees} action={<Link href="/cost-control">Cost control</Link>}><RankBars name="Cost against budget by project" data={spend} format={shortRupees} target={{ key: 'budget', label: 'Budget' }} /></ChartCard>
      <Waiting />
    </div>
    <section className={s.panel}><div className={s.split}><h2 className={s.h3}>Open projects</h2><Link href="/modules/tower" className={s.link}>Control tower</Link></div>
      <DataTable label="Open projects" rows={open} empty="No open projects." cols={[{ label: 'Project', cell: (p) => <Link className={s.link} href={`/projects/${p.id}`}>{p.name}</Link> }, { label: 'Client', cell: (p) => p.clients?.name || p.client || 'Not set' }, { label: 'Work done', right: true, cell: (p) => `${n(p.completion_pct)}%` }, { label: 'Time used', right: true, cell: (p) => (timeUsed(p) === null ? '–' : `${timeUsed(p)}%`) }, { label: 'Cost', right: true, cell: (p) => rupees(costs.get(p.id)?.total_actual_cost) }, { label: 'Billed', right: true, cell: (p) => rupees(costs.get(p.id)?.total_billed) }, { label: 'Health', cell: (p) => <StatusBadge status={health(p)[0]} variant={health(p)[1]} /> }]} /></section>
  </>;
}

const TASK_GROUPS = ['To Do', 'In Progress', 'Review', 'Completed', 'Blocked'];
function Sites({ projects, project }: ViewProps) {
  const me = useMe(); const now = today(); const eq = { project_id: project || undefined }; const seesAll = roleIn(me.role, 'HR_MANAGER', 'PROJECT_MANAGER', 'ENGINEER', 'ACCOUNTS_HEAD', 'DIRECTOR', 'MD');
  const tasks = useRows({ table: 'tasks', select: 'id, title, status, due_date, project_id', eq }), dates = useRows({ table: 'project_milestones', select: 'id, title, target_date, status, project_id', eq, order: 'target_date', asc: true }), reports = useRows({ table: 'site_reports', eq, order: 'report_date', limit: 200 }), incidents = useRows({ table: 'safety_incidents', eq }), ncr = useRows({ table: 'ncr_reports', select: 'id, status', eq }), stock = useRows({ table: 'materials' }), people = useRows({ table: 'v_daily_attendance', order: 'date', limit: 300, skip: !seesAll });
  const error = firstError(tasks, dates, reports, incidents, ncr, stock, people); if (tasks.loading || reports.loading || dates.loading) return <p className={s.muted} role="status">Loading…</p>;
  const nameOf = (id: string) => projects.find((p) => p.id === id)?.name || 'Project'; const open = projects.filter((p) => p.status !== 'Completed'); const late = tasks.rows.filter((t) => t.status !== 'Completed' && t.due_date && t.due_date < now); const reported = new Set(reports.rows.filter((r) => r.report_date === now).map((r) => r.project_id)); const running = open.filter((p) => p.status === 'Active' || p.status === 'Delayed'); const low = stock.rows.filter((r) => n(r.reorder_level) > 0 && n(r.current_stock) <= n(r.reorder_level));
  const progress = open.map((p) => { const all = p.start_date && p.end_date ? daysBetween(p.start_date, p.end_date) : 0; return { label: p.name as string, value: n(p.completion_pct), time: all > 0 ? Math.min(100, Math.max(0, Math.round(daysBetween(p.start_date, now) / all * 100))) : 0 }; }).slice(0, 8);
  const next = dates.rows.filter((d) => d.status !== 'achieved').slice(0, 6); const unsafe = incidents.rows.filter((i) => !['Resolved', 'Closed'].includes(i.status)).length; const badWork = ncr.rows.filter((r) => r.status !== 'closed').length;
  return <>
    {error && <Note tone="bad">{error}</Note>}
    <Kpis items={[{ label: 'Site reports today', value: `${running.filter((p) => reported.has(p.id)).length} of ${running.length}`, meta: 'Running sites' }, { label: 'Late tasks', value: late.length, meta: `${tasks.rows.filter((t) => t.status !== 'Completed').length} open tasks`, tone: late.length ? 'negative' : 'positive' }, { label: 'Safety incidents open', value: unsafe, tone: unsafe ? 'negative' : 'positive' }, { label: 'Quality issues open', value: badWork, tone: badWork ? 'negative' : 'positive' }]} />
    <div className={s.two}>
      <section className={s.panel}><div><h2 className={s.h3}>Work done against time</h2><p className={`${s.muted} ${s.small}`}>Bar: work done. Upright mark: time already used.</p></div>{progress.length ? <div className={s.stackList}>{progress.map((p) => <div key={p.label} className={s.meter}><div className={s.split}><span>{p.label}</span><b>{p.value}%<small> (time {p.time}%)</small></b></div><div className={s.bar2}><i style={{ width: `${p.value}%` }} />{p.time > 0 && <u style={{ left: `calc(${p.time}% - 1px)` }} />}</div></div>)}</div> : <p className={s.muted}>No open projects.</p>}</section>
      <Waiting />
    </div>
    <div className={s.two}>
      {seesAll && <Attendance rows={people.rows} />}
      <section className={s.panel}><div className={s.split}><h2 className={s.h3}>Tasks by status</h2><Link href="/tasks/board" className={s.link}>Task board</Link></div><Shares name="Tasks by status" tones={['var(--text-muted)', 'var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--danger-solid)']} data={TASK_GROUPS.map((g) => ({ label: g, value: tasks.rows.filter((t) => t.status === g).length }))} /></section>
    </div>
    <div className={s.two}>
      <section className={s.panel}><div className={s.split}><h2 className={s.h3}>Next milestones</h2><Link href="/modules/schedule" className={s.link}>Schedule</Link></div><DataTable plain label="Next milestones" rows={next} empty="No milestones are planned." cols={[{ label: 'Milestone', cell: (r) => r.title }, { label: 'Project', cell: (r) => nameOf(r.project_id) }, { label: 'Date', cell: (r) => (r.target_date < now ? <StatusBadge status={`${daysBetween(r.target_date, now)} days late`} variant="danger" /> : showDate(r.target_date)) }]} /></section>
      <section className={s.panel}><div className={s.split}><h2 className={s.h3}>Material to reorder</h2><Link href="/materials" className={s.link}>Materials</Link></div><DataTable plain label="Material to reorder" rows={low.slice(0, 6)} empty="Nothing is low on stock." cols={[{ label: 'Item', cell: (r) => r.item_name }, { label: 'In stock', right: true, cell: (r) => `${count(r.current_stock)} ${r.unit}` }, { label: 'Reorder at', right: true, cell: (r) => `${count(r.reorder_level)} ${r.unit}` }]} /></section>
    </div>
    <section className={s.panel}><div className={s.split}><h2 className={s.h3}>Latest site reports</h2><Link href="/reports/site" className={s.link}>All reports</Link></div><DataTable label="Latest site reports" rows={reports.rows.slice(0, 5)} empty="No site reports yet." cols={[{ label: 'Date', cell: (r) => showDate(r.report_date) }, { label: 'Project', cell: (r) => nameOf(r.project_id) }, { label: 'Work done', cell: (r) => r.work_completed }, { label: 'Problems', cell: (r) => r.issues_faced || 'None' }]} /></section>
  </>;
}

/** People present, half a day, on leave and absent on each of the last 14 days. */
function Attendance({ rows }: { rows: Row[] }) {
  const series = [{ key: 'present', label: 'Present' }, { key: 'half', label: 'Half day' }, { key: 'leave', label: 'On leave' }, { key: 'absent', label: 'Absent' }]; const groups: Record<string, string> = { Present: 'present', 'Work From Home': 'present', 'On Duty': 'present', 'Half Day': 'half', Leave: 'leave', Absent: 'absent' };
  const data = Array.from({ length: 14 }, (_, i) => { const d = addDays(today(), i - 13); const x: { label: string } & Record<string, string | number> = { label: showDate(d).slice(0, 6), present: 0, half: 0, leave: 0, absent: 0 }; for (const r of rows) if (String(r.date).slice(0, 10) === d && groups[r.status]) x[groups[r.status]] = n(x[groups[r.status]]) + n(r.people); return x; });
  return <ChartCard title="Attendance, last 14 days" note="How many people were present, away for half a day, on leave or absent each day." data={data} series={series} format={count} action={<Link href="/attendance">Mark attendance</Link>} empty="No attendance was marked in the last 14 days."><Bars stacked whole name="Attendance over the last 14 days" data={data} series={series} format={count} height={230} /></ChartCard>;
}

function Finance({ projects, project }: ViewProps) {
  const m = useMoney(project); const eq = { project_id: project || undefined }; const expenses = useRows({ table: 'expenses', select: 'id, title, amount, category, date, status', eq, order: 'date' }), orders = useRows({ table: 'purchase_orders', select: 'id, po_number, total_amount, status, expected_delivery, vendors(name)', eq });
  if (m.loading || expenses.loading || orders.loading) return <p className={s.muted} role="status">Loading…</p>;
  const month = lastMonths()[11]; const cash = m.months.find((x) => x.key === month)!; const claims = expenses.rows.filter((e) => e.status === 'Approved'); const waiting = expenses.rows.filter((e) => e.status === 'Pending'); const toPay = orders.rows.filter((o) => o.status === 'Received'); const placed = orders.rows.filter((o) => ['Approved', 'Ordered', 'Partially Received'].includes(o.status));
  const from = `${lastMonths()[9]}-01`; const recent = expenses.rows.filter((e) => e.date >= from && e.status !== 'Rejected'); const kinds = [...new Set(recent.map((e) => e.category as string))].map((k) => ({ label: k, value: sum(recent.filter((e) => e.category === k), 'amount') })).sort((a, b) => b.value - a.value); const nameOf = (id: string) => projects.find((p) => p.id === id)?.name || 'Project';
  return <>
    {(m.error || firstError(expenses, orders)) && <Note tone="bad">{m.error || firstError(expenses, orders)}</Note>}
    <Kpis items={[{ label: 'Received this month', value: cash.received, money: true, meta: `Billed ${shortRupees(cash.billed)}` }, { label: 'To receive', value: sum(m.due, 'balance_due'), money: true, meta: m.late.length ? `${m.late.length} ${m.late.length === 1 ? 'bill is' : 'bills are'} late` : 'Nothing is late', tone: m.late.length ? 'negative' : 'positive' }, { label: 'To pay now', value: sum(toPay, 'total_amount') + sum(claims, 'amount'), money: true, meta: `${toPay.length} orders, ${claims.length} expenses` }, { label: 'Retention held by clients', value: sum(m.margin.rows, 'retention_held'), money: true }]} />
    <div className={s.two}>
      <ChartCard title="Money in and cost" note="Money received from clients next to what the work cost, before GST." brief={shortRupees} totals="sum" range={{ word: 'months', of: [6, 12] }} data={m.months} series={[{ key: 'received', label: 'Received', slot: 1 }, { key: 'cost', label: 'Cost', slot: 2 }]} format={rupees}>{(d) => <Bars name="Money received and cost by month" data={d} series={[{ key: 'received', label: 'Received', slot: 1 }, { key: 'cost', label: 'Cost', slot: 2 }]} format={rupees} axis={shortRupees} />}</ChartCard>
      <ChartCard title="What clients owe, by age" note="Posted bills that are not fully paid, grouped by how late they are." data={m.ages} series={[{ key: 'value', label: 'To receive' }]} format={rupees} action={<Link href="/billing">Billing</Link>} empty="Clients owe nothing."><RankBars name="What clients owe by age" data={m.ages} format={rupees} series={[{ key: 'value', label: 'To receive' }]} /></ChartCard>
    </div>
    <section className={s.panel}><h2 className={s.h3}>Bills to collect</h2><DataTable plain label="Bills to collect" rows={[...m.due].sort((a, b) => n(b.days_overdue) - n(a.days_overdue)).slice(0, 8).map((r) => ({ ...r, id: r.invoice_id }))} empty="Every posted bill is paid." cols={[{ label: 'Bill', cell: (r) => r.invoice_number }, { label: 'Project', cell: (r) => nameOf(r.project_id) }, { label: 'Due', cell: (r) => showDate(r.due_date) }, { label: 'To receive', right: true, cell: (r) => rupees(r.balance_due) }, { label: 'Status', cell: (r) => (n(r.days_overdue) > 0 ? <StatusBadge status={`${r.days_overdue} days late`} variant="danger" /> : <StatusBadge status="Not due" />) }]} /></section>
    <div className={s.two}>
      <ChartCard title="Expenses by type" note="Everything claimed in the last 3 months, except rejected claims." data={kinds} series={[{ key: 'value', label: 'Amount' }]} format={rupees} action={<Link href="/expenses">Expenses</Link>} empty="No expenses in the last 3 months."><RankBars name="Expenses by type" data={kinds} format={rupees} /></ChartCard>
      <section className={s.panel}><div className={s.split}><h2 className={s.h3}>Orders and claims</h2><Link href="/procurement" className={s.link}>Purchase orders</Link></div><ul className={s.todo}>{([[`${toPay.length} received orders to pay`, sum(toPay, 'total_amount'), '/procurement'], [`${placed.length} orders still to arrive`, sum(placed, 'total_amount'), '/procurement'], [`${claims.length} approved expenses to pay`, sum(claims, 'amount'), '/expenses'], [`${waiting.length} expenses waiting for approval`, sum(waiting, 'amount'), '/expenses']] as const).map(([t, v, h]) => <li key={t}><Link href={h}>{t}</Link><b>{rupees(v)}</b></li>)}</ul></section>
    </div>
  </>;
}

function People() {
  const now = today(); const staff = useRows({ table: 'employees', select: 'id, name, department, status, joining_date', order: 'name', asc: true }), att = useRows({ table: 'v_daily_attendance', order: 'date', limit: 300 }), leave = useRows({ table: 'leave_requests', select: 'id, employee_id, leave_type, start_date, end_date, status', order: 'start_date', asc: true });
  if (staff.loading || leave.loading) return <p className={s.muted} role="status">Loading…</p>;
  const active = staff.rows.filter((e) => e.status === 'Active'); const who = (id: string) => staff.rows.find((e) => e.id === id)?.name || 'Former employee'; const mark = (...k: string[]) => sum(att.rows.filter((r) => String(r.date).slice(0, 10) === now && k.includes(r.status)), 'people'); const marked = sum(att.rows.filter((r) => String(r.date).slice(0, 10) === now), 'people');
  const away = leave.rows.filter((l) => l.status === 'Approved' && l.end_date >= now && l.start_date <= addDays(now, 14)); const off = away.filter((l) => l.start_date <= now).length; const wait = leave.rows.filter((l) => l.status === 'Pending'); const joined = active.filter((e) => e.joining_date && e.joining_date >= addDays(now, -30)).length;
  const dept = [...new Set(active.map((e) => (e.department as string) || 'No department'))].map((d) => ({ label: d, value: active.filter((e) => (e.department || 'No department') === d).length })).sort((a, b) => b.value - a.value).slice(0, 8);
  return <>
    {firstError(staff, att, leave) && <Note tone="bad">{firstError(staff, att, leave)}</Note>}
    <Kpis items={[{ label: 'Active people', value: active.length, meta: joined ? `${joined} joined in the last 30 days` : undefined }, { label: 'Present today', value: marked ? mark('Present', 'Work From Home', 'On Duty', 'Half Day') : 'Not marked', meta: `${marked} of ${active.length} marked` }, { label: 'On leave today', value: off }, { label: 'Leave requests waiting', value: wait.length, tone: wait.length ? 'negative' : 'positive' }]} />
    <div className={s.two}><Attendance rows={att.rows} />
      <ChartCard title="People by department" data={dept} series={[{ key: 'value', label: 'People' }]} format={count} action={<Link href="/employees">Employees</Link>}><RankBars name="People by department" data={dept} format={count} /></ChartCard></div>
    <div className={s.two}>
      <section className={s.panel}><div className={s.split}><h2 className={s.h3}>Leave to decide</h2><Link href="/leave" className={s.link}>Leave</Link></div><DataTable plain label="Leave to decide" rows={wait.slice(0, 6)} empty="No requests are waiting." cols={[{ label: 'Person', cell: (r) => who(r.employee_id) }, { label: 'Type', cell: (r) => r.leave_type }, { label: 'Dates', cell: (r) => `${showDate(r.start_date)} to ${showDate(r.end_date)}` }]} /></section>
      <section className={s.panel}><h2 className={s.h3}>Away in the next 14 days</h2><DataTable plain label="Away in the next 14 days" rows={away.slice(0, 6)} empty="Nobody has leave planned." cols={[{ label: 'Person', cell: (r) => who(r.employee_id) }, { label: 'Type', cell: (r) => r.leave_type }, { label: 'Dates', cell: (r) => `${showDate(r.start_date)} to ${showDate(r.end_date)}` }]} /></section>
    </div>
  </>;
}
