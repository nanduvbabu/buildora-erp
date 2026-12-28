'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/PageHeader';
import { Bars, ChartCard } from '@/components/charts';
import { getEmployees, type Employee } from '@/lib/services/employeeService';
import { getMonthlyAttendance, WORKED, type AttendanceRecord, type AttendanceStatus } from '@/lib/services/attendanceService';
import { exportToCSV } from '@/lib/utils/csvExport';
import { friendlyError } from '@/lib/utils/errors';
import { today } from '@/features/calc';
import { DataTable, Kpis, Note } from '@/features/ui';
import s from '@/features/features.module.css';

const SERIES = [{ key: 'work', label: 'At work' }, { key: 'half', label: 'Half day' }, { key: 'leave', label: 'On leave' }, { key: 'absent', label: 'Absent' }];

export default function AttendanceReportsPage() {
  const [month, setMonth] = useState(today().slice(0, 7)); const [people, setPeople] = useState<Employee[]>([]); const [marks, setMarks] = useState<AttendanceRecord[] | null>(null); const [error, setError] = useState('');
  const load = useCallback(async () => { try { const [y, m] = month.split('-').map(Number); const [p, a] = await Promise.all([getEmployees(), getMonthlyAttendance(y, m)]); setPeople(p); setMarks(a); setError(''); } catch (e) { setMarks([]); setError(friendlyError(e)); } }, [month]); useEffect(() => { queueMicrotask(() => void load()); }, [load]);
  const rows = useMemo(() => people.map((p) => {
    const mine = (marks || []).filter((r) => r.employee_id === p.id); const c = (...x: AttendanceStatus[]) => mine.filter((r) => r.status && x.includes(r.status)).length; const counted = mine.filter((r) => r.status && r.status in WORKED); const worked = counted.reduce((a, r) => a + WORKED[r.status!]!, 0);
    return { id: p.id, name: p.name, title: p.role, dept: p.department, active: p.status === 'Active', logged: mine.length, present: c('Present', 'Work From Home'), duty: c('On Duty'), half: c('Half Day'), leave: c('Leave'), absent: c('Absent'), off: c('Week Off', 'Holiday'), worked, counted: counted.length, rate: counted.length ? Math.round((worked / counted.length) * 100) : null };
  }).filter((r) => (r.active || r.logged)), [people, marks]);
  const ids = useMemo(() => new Set(rows.map((r) => r.id)), [rows]);
  const byDay = useMemo(() => { const m = new Map<string, Record<string, number>>(); for (const r of marks || []) { if (!r.status || !ids.has(r.employee_id)) continue; const d = m.get(r.date) || { work: 0, half: 0, leave: 0, absent: 0 }; if (['Present', 'On Duty', 'Work From Home'].includes(r.status)) d.work++; else if (r.status === 'Half Day') d.half++; else if (r.status === 'Leave') d.leave++; else if (r.status === 'Absent') d.absent++; m.set(r.date, d); } return [...m].sort().map(([d, v]) => ({ label: String(Number(d.slice(8))), ...v })); }, [marks, ids]);
  const counted = rows.reduce((a, r) => a + r.counted, 0), worked = rows.reduce((a, r) => a + r.worked, 0);
  return (
    <div className={s.page}>
      <PageHeader group="People" title="Attendance report" help="One month for each person. Weekly offs and holidays do not count against anyone." actions={<><input className={`${s.input} ${s.auto}`} type="month" aria-label="Month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /><Link href="/payroll" className={s.btn}>Open payroll</Link></>} />
      {error && <Note tone="bad">{error}</Note>}
      {!marks ? <p className={s.muted} role="status">Loading…</p> : <>
        <Kpis items={[{ label: 'Attendance', value: counted ? `${Math.round((worked / counted) * 100)}%` : '–' }, { label: 'Days worked', value: worked }, { label: 'Days absent', value: rows.reduce((a, r) => a + r.absent, 0) }, { label: 'People below 80%', value: rows.filter((r) => r.rate !== null && r.rate < 80).length }]} />
        <ChartCard title="People each day" note="How many people were present, away for half a day, on leave or absent each day." series={SERIES} data={byDay} empty="No attendance was marked in this month."><Bars data={byDay} series={SERIES} format={String} name="People each day" whole stacked /></ChartCard>
        <DataTable label="Attendance by person" rows={rows} empty="No employees yet."
          tools={(shown) => <button type="button" className={s.btn} disabled={!shown.length} onClick={() => exportToCSV(`attendance-report-${month}`, ['Employee', 'Job title', 'Department', 'Month', 'Present', 'On duty', 'Half days', 'Leave', 'Absent', 'Off days', 'Days worked', 'Attendance %'], shown.map((r) => [r.name, r.title, r.dept || '', month, r.present, r.duty, r.half, r.leave, r.absent, r.off, r.worked, r.rate ?? '']))}>Export CSV</button>} cols={[{ label: 'Employee', cell: (r) => <Link className={s.link} href={`/employees/${r.id}`}>{r.name}</Link> }, { label: 'Department', cell: (r) => r.dept || '–' }, { label: 'Present', right: true, cell: (r) => r.present }, { label: 'On duty', right: true, cell: (r) => r.duty }, { label: 'Half days', right: true, cell: (r) => r.half }, { label: 'Leave', right: true, cell: (r) => r.leave }, { label: 'Absent', right: true, cell: (r) => r.absent }, { label: 'Off days', right: true, cell: (r) => r.off }, { label: 'Attendance', right: true, cell: (r) => (r.rate === null ? 'Not marked' : `${r.rate}%`) }]} /></>}
    </div>
  );
}
