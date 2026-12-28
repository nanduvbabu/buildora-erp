'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { getEmployeeAttendanceRange, hoursWorked, STATUS_CONFIG, type AttendanceRecord } from '@/lib/services/attendanceService';
import { exportToCSV } from '@/lib/utils/csvExport';
import { friendlyError } from '@/lib/utils/errors';
import { roleIn, seesPay } from '@/lib/utils/roles';
import { r2, today } from '@/features/calc';
import { useRows } from '@/features/data';
import { dayName, mondayOf, WeekBar, weekOf } from '@/features/WeekBar';
import { DataTable, Kpis, Note, useMe } from '@/features/ui';
import s from '@/features/features.module.css';

export default function TimesheetsPage() {
  const me = useMe(); const others = roleIn(me.role, 'HR_MANAGER', 'PROJECT_MANAGER', 'ENGINEER') || seesPay(me.role); const people = useRows({ table: 'employees', select: 'id, name, status', order: 'name', asc: true, skip: !others }); const [chosen, setChosen] = useState(''); const who = chosen || me.employeeId || people.rows[0]?.id || '';
  const [monday, setMonday] = useState(mondayOf(today())); const [rows, setRows] = useState<AttendanceRecord[] | null>(null); const [error, setError] = useState(''); const days = useMemo(() => weekOf(monday), [monday]);
  const load = useCallback(async () => { if (!who) { setRows([]); return; } try { setRows(await getEmployeeAttendanceRange(who, days[0], days[6])); setError(''); } catch (e) { setRows([]); setError(friendlyError(e)); } }, [who, days]); useEffect(() => { queueMicrotask(() => void load()); }, [load]);
  const list = days.map((d) => { const r = rows?.find((x) => x.date === d); return { id: d, day: dayName(d), r, hours: hoursWorked(r) }; }); const total = r2(list.reduce((a, x) => a + x.hours, 0)); const extra = r2(list.reduce((a, x) => a + Math.max(0, x.hours - 9), 0)); const over = r2(Math.max(extra, total - 48, 0));
  return (
    <div className={s.page}>
      <PageHeader group="People" title="Timesheets" help="Hours worked in one week, from the times in and out." />
      {error && <Note tone="bad">{error}</Note>}{!who && !people.loading && <Note tone="warn">Your login is not linked to an employee record. Ask an administrator to link it.</Note>}
      {rows && <Kpis items={[{ label: 'Hours this week', value: total }, { label: 'Over the legal limit', value: over, meta: 'above 9 hours a day or 48 a week' }, { label: 'Days worked', value: list.filter((x) => x.hours > 0).length }]} />}
      <DataTable label="Timesheet" loading={!rows} rows={list} empty="" lead={<>{others && <select className={`${s.input} ${s.auto}`} aria-label="Employee" value={who} onChange={(e) => setChosen(e.target.value)}>{people.rows.filter((p) => p.status === 'Active' || p.id === who).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}<WeekBar monday={monday} onChange={setMonday} /></>}
        tools={() => <button type="button" className={s.btn} disabled={!rows?.length} onClick={() => exportToCSV(`timesheet-${monday}`, ['Employee', 'Date', 'Status', 'In', 'Out', 'Hours'], list.map((x) => [x.r?.employees?.name || '', x.id, x.r?.status || 'Not marked', x.r?.check_in || '', x.r?.check_out || '', x.hours]))}>Export CSV</button>} cols={[{ label: 'Day', cell: (r) => r.day }, { label: 'Status', cell: (r) => { const c = STATUS_CONFIG[r.r?.status as keyof typeof STATUS_CONFIG]; return <StatusBadge status={c?.label || 'Not marked'} variant={c?.tone || 'neutral'} />; } }, { label: 'In', cell: (r) => r.r?.check_in || '–' }, { label: 'Out', cell: (r) => r.r?.check_out || '–' }, { label: 'Hours', right: true, cell: (r) => (r.hours ? r.hours : '–') }]} />
      <p className={s.muted}>A full day without times counts as 8 hours and a half day as 4.</p>
    </div>
  );
}
