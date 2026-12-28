'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/PageHeader';
import { getEmployees, type Employee } from '@/lib/services/employeeService';
import { getEmployeeShifts, getShifts, type EmployeeShift, type Shift } from '@/lib/services/shiftService';
import { exportToCSV } from '@/lib/utils/csvExport';
import { friendlyError } from '@/lib/utils/errors';
import { today } from '@/features/calc';
import { useRows } from '@/features/data';
import { dayName, mondayOf, WeekBar, weekOf } from '@/features/WeekBar';
import { DataTable, Kpis, Note } from '@/features/ui';
import s from '@/features/features.module.css';

export default function ShiftCalendarPage() {
  const [people, setPeople] = useState<Employee[]>([]); const [shifts, setShifts] = useState<Shift[]>([]); const [given, setGiven] = useState<EmployeeShift[] | null>(null); const [error, setError] = useState(''); const [monday, setMonday] = useState(mondayOf(today())); const days = weekOf(monday);
  const leave = useRows({ table: 'leave_requests', select: 'id, employee_id, start_date, end_date', eq: { status: 'Approved' } });
  const load = useCallback(async () => { try { const [e, a, b] = await Promise.all([getEmployees(), getShifts(), getEmployeeShifts()]); setPeople(e); setShifts(a); setGiven(b); setError(''); } catch (e) { setGiven([]); setError(friendlyError(e)); } }, []); useEffect(() => { queueMicrotask(() => void load()); }, [load]);
  const on = (id: string, day: string) => { if (leave.rows.some((l) => l.employee_id === id && l.start_date <= day && l.end_date >= day)) return 'On leave'; const g = (given || []).filter((x) => x.employee_id === id && x.effective_from <= day).sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0]; return g ? g.shifts || shifts.find((x) => x.id === g.shift_id) || null : null; };
  const rows = people.filter((p) => (!p.status || p.status === 'Active')).map((p) => ({ id: p.id!, name: p.name, title: p.role, week: days.map((d) => on(p.id!, d)) })); const cell = (x: ReturnType<typeof on>) => (x === null ? 'No shift' : typeof x === 'string' ? x : `${x.name} ${x.start_time.slice(0, 5)}-${x.end_time.slice(0, 5)}`);
  return (
    <div className={s.page}>
      <PageHeader group="People" title="Shift calendar" help="Who works when, with approved leave taken out." actions={<Link href="/shifts" className={s.btn}>Change shifts</Link>} />
      {(error || leave.error) && <Note tone="bad">{error || leave.error}</Note>}
      {given && !error && <Kpis items={[{ label: 'People', value: rows.length }, { label: 'On a shift this week', value: rows.filter((r) => r.week.some((x) => x && typeof x !== 'string')).length }, { label: 'On leave this week', value: rows.filter((r) => r.week.includes('On leave')).length }, { label: 'No shift', value: rows.filter((r) => r.week.every((x) => x === null)).length }]} />}
      <DataTable label="Shift calendar" loading={!given} rows={rows} lead={<WeekBar monday={monday} onChange={setMonday} />}
        tools={(shown) => <button type="button" className={s.btn} disabled={!shown.length} onClick={() => exportToCSV(`shifts-${monday}`, ['Employee', ...days], shown.map((r) => [r.name, ...(r.week as ReturnType<typeof on>[]).map(cell)]))}>Export CSV</button>} empty="No employees found." cols={[{ label: 'Employee', cell: (r) => <>{r.name}<br /><small className={s.muted}>{r.title}</small></> }, ...days.map((d, i) => ({ label: `${dayName(d)}${d === today() ? ' (today)' : ''}`, cell: (r: { week?: ReturnType<typeof on>[] }) => { const x = r.week![i]; return x === null ? <span className={s.muted}>–</span> : typeof x === 'string' ? <span className={s.muted}>{x}</span> : <><strong>{x.name}</strong><br /><small>{x.start_time.slice(0, 5)} to {x.end_time.slice(0, 5)}</small></>; } }))]} />
    </div>
  );
}
