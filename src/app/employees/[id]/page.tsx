'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { deleteEmployee, getEmployeeById, type Employee } from '@/lib/services/employeeService';
import { STATUS_CONFIG, type AttendanceStatus } from '@/lib/services/attendanceService';
import { MONTHS } from '@/lib/services/payrollService';
import { friendlyError } from '@/lib/utils/errors';
import { roleIn, seesPay } from '@/lib/utils/roles';
import { askConfirm, notify, showError } from '@/lib/ui/dialogs';
import { addDays, n, today } from '@/features/calc';
import { useRows } from '@/features/data';
import { PersonTop } from '@/features/PersonTop';
import { EmployeeForm } from '@/features/EmployeeForm';
import { DataTable, Facts, Kpis, Note, rupees, showDate, Tabs, useMe } from '@/features/ui';
import s from '@/features/features.module.css';

type Tab = 'about' | 'attendance' | 'leave' | 'pay' | 'tasks';

export default function EmployeeProfilePage() {
  const { id } = useParams<{ id: string }>(); const router = useRouter(); const me = useMe(); const hr = roleIn(me.role, 'HR_MANAGER'); const own = me.employeeId === id; const pay = own || seesPay(me.role);
  const [person, setPerson] = useState<Employee | null | undefined>(undefined); const [error, setError] = useState(''); const [tab, setTab] = useState<Tab>('about'); const [editing, setEditing] = useState(false); const eq = { employee_id: id };
  const load = useCallback(async () => { try { setPerson(await getEmployeeById(id)); setError(''); } catch (e) { setPerson(null); setError(friendlyError(e)); } }, [id]); useEffect(() => { queueMicrotask(() => void load()); }, [load]);
  const marks = useRows({ table: 'attendance', select: 'id, date, status, check_in, check_out, notes', eq, order: 'date', limit: 40 }), leave = useRows({ table: 'leave_requests', eq, order: 'start_date' }), balance = useRows({ table: 'leave_balances', eq: { ...eq, year: today().slice(0, 4) } }), slips = useRows({ table: 'payroll_runs', eq, order: 'generated_at', skip: !pay }), tasks = useRows({ table: 'tasks', select: 'id, title, status, due_date, project_id, projects(name)', eq: { assigned_to: id }, order: 'due_date', asc: true }), boss = useRows({ table: 'employees', select: 'id, name', eq: { id: person?.manager_id }, skip: !person?.manager_id });
  const days = useMemo(() => { const by = new Map(marks.rows.map((r) => [String(r.date).slice(0, 10), r])); return Array.from({ length: 30 }, (_, i) => { const d = addDays(today(), i - 29); return { d, r: by.get(d) }; }); }, [marks.rows]);
  if (person === undefined) return <p className={s.muted} role="status">Loading…</p>;
  if (!person) return <div className={s.page}><PageHeader group="People" title="Employee not found" /><Note tone={error ? 'bad' : 'info'}>{error || 'This record may have been deleted.'} <Link href="/employees" className={s.link}>Back to employees</Link></Note></div>;
  const count = (...k: string[]) => days.filter((x) => x.r && k.includes(x.r.status)).length; const present = count('Present', 'Work From Home', 'On Duty'); const marked = days.filter((x) => x.r && !['Week Off', 'Holiday'].includes(x.r.status)).length; const b = balance.rows[0];
  const remove = async () => { if (!(await askConfirm(`Delete ${person.name}?`, { action: 'Delete', danger: true, body: 'Their attendance, leave and salary records are deleted too. If the person has left, set the status to Inactive instead.' }))) return; try { await deleteEmployee(id); notify('Employee deleted'); router.push('/employees'); } catch (e) { showError(e, 'The employee was not deleted'); } };
  return (
    <div className={s.page}>
      <PersonTop name={person.name} sub={[person.role, person.department, person.employee_id].filter(Boolean).join(', ')} badge={person.status} photo={person.avatar_url} actions={<>{hr && <><button type="button" className={`${s.btn} ${s.danger}`} onClick={() => void remove()}>Delete</button><button type="button" className={`${s.btn} ${s.main}`} onClick={() => setEditing(true)}>Edit</button></>}</>} />
      <Tabs<Tab> label="Employee sections" value={tab} onChange={setTab} items={[['about', 'About'], ['attendance', 'Attendance'], ['leave', 'Leave'], ['tasks', 'Tasks'], ...(pay ? [['pay', 'Salary'] as [Tab, string]] : [])]} />
      {tab === 'about' && <><section className={s.panel}><Facts items={[['Phone', person.phone ? <a key="p" className={s.link} href={`tel:${person.phone}`}>{person.phone}</a> : 'Not set'], ['Email', person.email ? <a key="e" className={s.link} href={`mailto:${person.email}`}>{person.email}</a> : 'Not set'], ['Works at', person.project || 'Head office'], ['Reports to', person.manager_id ? boss.rows[0]?.name : 'Nobody'], ['Joined', showDate(person.joining_date)], ['Monthly salary', pay ? (person.salary ? rupees(person.salary) : 'Not set') : null]]} /></section></>}
      {tab === 'attendance' && (marks.error ? <Note tone="bad">{marks.error}</Note> : <>
        <Kpis items={[{ label: 'Present, last 30 days', value: present, meta: marked ? `${Math.round((present + count('Half Day') / 2) / marked * 100)}% of marked days` : 'Nothing marked' }, { label: 'Absent', value: count('Absent') }, { label: 'On leave', value: count('Leave') }, { label: 'Half days', value: count('Half Day') }]} />
        <section className={s.panel}><div className={s.split}><h2 className={s.h3}>Last 30 days</h2>{roleIn(me.role, 'HR_MANAGER', 'PROJECT_MANAGER') && <Link href="/attendance" className={s.link}>Mark attendance</Link>}</div><ol className={s.days}>{days.map(({ d, r }) => { const c = r && STATUS_CONFIG[r.status as AttendanceStatus]; return <li key={d} title={`${showDate(d)}: ${r?.status || 'not marked'}${r?.notes ? `, ${r.notes}` : ''}`} style={c && c.tone !== 'neutral' ? { background: `var(--status-${c.tone}-bg)` } : undefined}><small>{showDate(d).slice(0, 6)}</small><b>{r ? c?.label || r.status : 'Not marked'}</b></li>; })}</ol></section></>)}
      {tab === 'leave' && <>{b && <Kpis items={([['Annual', 'annual'], ['Sick', 'sick'], ['Casual', 'casual']] as const).map(([l, k]) => ({ label: `${l} leave left`, value: n(b[`${k}_total`]) - n(b[`${k}_used`]), meta: `${n(b[`${k}_used`])} of ${n(b[`${k}_total`])} used` }))} />}{(own || hr) && <div className={s.group}><Link href="/leave?new=1" className={s.btn}>Ask for leave</Link></div>}<DataTable label="Leave" rows={leave.rows} empty={leave.error || 'No leave requests.'} cols={[{ label: 'Type', cell: (r) => r.leave_type }, { label: 'From', cell: (r) => showDate(r.start_date) }, { label: 'To', cell: (r) => showDate(r.end_date) }, { label: 'Reason', cell: (r) => r.reason || '–' }, { label: 'Status', cell: (r) => <StatusBadge status={r.status} /> }]} /></>}
      {tab === 'tasks' && <DataTable label="Tasks" rows={tasks.rows} empty={tasks.error || 'No tasks.'} cols={[{ label: 'Task', cell: (r) => r.title }, { label: 'Project', cell: (r) => r.projects?.name || (r.project_id ? 'Another project' : 'No project') }, { label: 'Due', cell: (r) => showDate(r.due_date) }, { label: 'Status', cell: (r) => <StatusBadge status={r.status} /> }]} />}
      {tab === 'pay' && pay && <DataTable label="Salary records" rows={slips.rows} empty={slips.error || 'No salary has been saved yet.'} cols={[{ label: 'Month', cell: (r) => `${MONTHS[r.period_month - 1]} ${r.period_year}` }, { label: 'Salary', right: true, cell: (r) => rupees(r.gross_salary) }, { label: 'Unpaid days', right: true, cell: (r) => r.absent_days }, { label: 'Deductions', right: true, cell: (r) => rupees(n(r.gross_salary) - n(r.net_salary)) }, { label: 'Net salary', right: true, cell: (r) => <b>{rupees(r.net_salary)}</b> }]} />}
      {editing && <EmployeeForm person={person} onClose={() => setEditing(false)} onDone={() => { setEditing(false); void load(); }} />}
    </div>
  );
}
