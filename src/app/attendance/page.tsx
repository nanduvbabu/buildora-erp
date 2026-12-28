'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { ALL_STATUSES, bulkMarkAttendance, getAuditLog, getDailyAttendance, markAttendance, STATUS_CONFIG, WORKED, type AttendanceRecord, type AttendanceStatus, type AuditLogEntry } from '@/lib/services/attendanceService';
import { exportToCSV } from '@/lib/utils/csvExport';
import { friendlyError } from '@/lib/utils/errors';
import { roleIn, seesPay } from '@/lib/utils/roles';
import { askConfirm, notify, showError } from '@/lib/ui/dialogs';
import { addDays, today } from '@/features/calc';
import { useRows, type Row } from '@/features/data';
import { DataTable, Drawer, Facts, Field, Kpis, Note, showDate, showTime, useMe } from '@/features/ui';
import s from '@/features/features.module.css';

const Mark = ({ status }: { status?: string | null }) => { const c = STATUS_CONFIG[status as AttendanceStatus]; return <StatusBadge status={c?.label || 'Not marked'} variant={c?.tone || 'neutral'} />; };

function MyAttendance({ id }: { id?: string }) {
  const rows = useRows({ table: 'attendance', eq: { employee_id: id }, order: 'date', limit: 62, skip: !id }); const month = today().slice(0, 7); const now = rows.rows.filter((r) => r.date.startsWith(month)); const count = (x: string) => now.filter((r) => r.status === x).length;
  return (
    <div className={s.page}>
      <PageHeader group="People" title="My attendance" help="Your last two months. Ask your site engineer or HR to correct a day." />
      {!id && <Note tone="warn">Your login is not linked to an employee record. Ask an administrator to link it.</Note>}{rows.error && <Note tone="bad">{rows.error}</Note>}
      {id && <><Kpis items={[{ label: 'Days worked this month', value: now.reduce((a, r) => a + (WORKED[r.status as AttendanceStatus] || 0), 0) }, { label: 'On leave', value: count('Leave') }, { label: 'Absent', value: count('Absent') }]} />
        {rows.loading ? <p className={s.muted} role="status">Loading…</p> : <DataTable label="My attendance" rows={rows.rows} empty="No attendance has been marked for you yet." cols={[{ label: 'Date', cell: (r) => showDate(r.date) }, { label: 'Status', cell: (r) => <Mark status={r.status} />, text: (r) => STATUS_CONFIG[r.status as AttendanceStatus]?.label || 'Not marked' }, { label: 'In', cell: (r) => r.check_in || '–' }, { label: 'Out', cell: (r) => r.check_out || '–' }]} />}</>}
    </div>
  );
}

type Form = { status: AttendanceStatus; check_in: string; check_out: string; reason: string; remarks: string };

function Register() {
  const me = useMe(); const may = roleIn(me.role, 'HR_MANAGER', 'PROJECT_MANAGER', 'ENGINEER'); const by = me.user?.employees?.name || me.user?.email || 'Unknown';
  const [date, setDate] = useState(today()); const [rows, setRows] = useState<AttendanceRecord[] | null>(null); const [error, setError] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set()); const [bulk, setBulk] = useState<AttendanceStatus>('Present'); const [open, setOpen] = useState<AttendanceRecord | null>(null); const [form, setForm] = useState<Form | null>(null); const [logs, setLogs] = useState<AuditLogEntry[]>([]); const [fault, setFault] = useState(''); const [busy, setBusy] = useState(false);
  const leave = useRows({ table: 'leave_requests', select: 'id, employee_id, start_date, end_date', eq: { status: 'Approved' } }); const away = useMemo(() => new Set(leave.rows.filter((l) => l.start_date <= date && l.end_date >= date).map((l) => l.employee_id as string)), [leave.rows, date]);
  const load = useCallback(async () => { try { setRows(await getDailyAttendance(date)); setError(''); } catch (e) { setRows([]); setError(friendlyError(e)); } }, [date]);
  useEffect(() => { queueMicrotask(() => { setPicked(new Set()); void load(); }); }, [load]);
  const all = rows || []; const locked = !may || date > today(); const count = (...x: AttendanceStatus[]) => all.filter((r) => r.status && x.includes(r.status)).length; const unmarked = all.filter((r) => !r.status);
  const run = async (work: () => Promise<void>, done: string) => { if (busy) return; setBusy(true); try { await work(); notify(done); setPicked(new Set()); await load(); } catch (e) { showError(e, 'Attendance was not saved'); } finally { setBusy(false); } };
  const markPicked = async () => {
    const list = all.filter((r) => picked.has(r.employee_id)); const change = list.filter((r) => r.status && r.status !== bulk).length;
    if (change && !(await askConfirm(`Change ${change} ${change === 1 ? 'mark' : 'marks'} already made?`, { action: 'Change', body: 'The old marks stay in the corrections log.' }))) return; await run(() => bulkMarkAttendance(list.map((r) => r.employee_id), date, bulk, by), `${list.length} marked ${STATUS_CONFIG[bulk].label.toLowerCase()}`);
  };
  const closeDay = async () => {
    const off = unmarked.filter((r) => away.has(r.employee_id)).map((r) => r.employee_id), rest = unmarked.filter((r) => !away.has(r.employee_id)).map((r) => r.employee_id);
    if (!(await askConfirm(`Close ${showDate(date)}?`, { action: 'Close the day', danger: true, body: `${rest.length} not marked will be marked absent${off.length ? `, and ${off.length} with approved leave will be marked on leave` : ''}. Absent days reduce pay.` }))) return; await run(async () => { await bulkMarkAttendance(off, date, 'Leave', by); await bulkMarkAttendance(rest, date, 'Absent', by); }, 'Day closed');
  };
  const show = async (r: AttendanceRecord) => { setOpen(r); setFault(''); setLogs([]); setForm({ status: r.status || (away.has(r.employee_id) ? 'Leave' : 'Present'), check_in: r.check_in || '', check_out: r.check_out || '', reason: '', remarks: r.remarks || '' }); try { setLogs(await getAuditLog(r.employee_id, date)); } catch (e) { setFault(friendlyError(e)); } };
  const save = async () => {
    if (!open || !form || busy) return; const bad = open.status && open.status !== form.status && !form.reason.trim() ? 'Write why this mark is being changed' : form.check_out && !form.check_in ? 'Enter the time in as well' : ''; setFault(bad); if (bad) return; setBusy(true);
    try { await markAttendance(open.employee_id, date, form.status, form.reason.trim(), form.remarks.trim(), open, by, { check_in: form.check_in || null, check_out: form.check_out || null }); notify('Attendance saved'); setOpen(null); await load(); } catch (e) { setFault(friendlyError(e)); } finally { setBusy(false); }
  };
  const toggle = (id: string) => setPicked((p) => { const x = new Set(p); if (!x.delete(id)) x.add(id); return x; });
  return (
    <div className={s.page}>
      <PageHeader group="People" title="Attendance" help="Mark who worked each day. Payroll uses these marks." actions={may && !locked && unmarked.length > 0 && <button type="button" className={s.btn} disabled={busy} onClick={() => void closeDay()}>Close the day</button>} />
      {(error || leave.error) && <Note tone="bad">{error || leave.error}</Note>}
      {rows && !error && <Kpis items={[{ label: 'At work', value: count('Present', 'On Duty', 'Work From Home', 'Half Day'), meta: `of ${all.length} people` }, { label: 'Absent', value: count('Absent') }, { label: 'On leave', value: count('Leave') }, { label: 'Not marked yet', value: unmarked.length }]} />}
      <DataTable label="Attendance" loading={!rows} lead={<><button type="button" className={s.btn} onClick={() => setDate(addDays(date, -1))}>Previous day</button><input className={`${s.input} ${s.auto}`} type="date" aria-label="Date" max={today()} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /><button type="button" className={s.btn} disabled={date >= today()} onClick={() => setDate(addDays(date, 1))}>Next day</button></>}
        tools={(shown) => <>{!locked && <><label className={s.check}><input type="checkbox" checked={shown.length > 0 && shown.every((r) => picked.has(r.employee_id))} onChange={(e) => setPicked(!e.target.checked ? new Set() : new Set(shown.map((r) => r.employee_id as string)))} /> Select all {shown.length}</label>{picked.size > 0 && <><span className={s.muted}>{picked.size} selected</span><select className={`${s.input} ${s.auto}`} aria-label="Mark selected as" value={bulk} onChange={(e) => setBulk(e.target.value as AttendanceStatus)}>{ALL_STATUSES.map((x) => <option key={x} value={x}>{STATUS_CONFIG[x].label}</option>)}</select><button type="button" className={`${s.btn} ${s.main}`} disabled={busy} onClick={() => void markPicked()}>{busy ? 'Saving…' : 'Mark selected'}</button></>}</>}<button type="button" className={s.btn} disabled={!shown.length} onClick={() => exportToCSV(`attendance-${date}`, ['Employee', 'Job title', 'Department', 'Site', 'Date', 'Status', 'In', 'Out', 'Marked by', 'Reason', 'Remarks'], shown.map((r) => [r.employees?.name || '', r.employees?.role || '', r.employees?.department || '', r.employees?.project || '', r.date, r.status || 'Not marked', r.check_in || '', r.check_out || '', r.marked_by || '', r.notes || '', r.remarks || '']))}>Export CSV</button></>} rows={all.map((r) => ({ ...r, id: r.employee_id, raw: r }))} onOpen={(r) => void show(r.raw)} empty="Add employees first." cols={[
        { label: 'Employee', cell: (r) => r.employees?.name }, ...(locked ? [] : [{ label: 'Select', cell: (r: Row) => <input type="checkbox" aria-label={`Select ${r.employees?.name}`} checked={picked.has(r.employee_id)} onClick={(e) => e.stopPropagation()} onChange={() => toggle(r.employee_id)} /> }]),
        { label: 'Job title', cell: (r) => r.employees?.role || '–' }, { label: 'Department', cell: (r) => r.employees?.department || '–' }, { label: 'Site', cell: (r) => r.employees?.project || '–' }, { label: 'Status', cell: (r) => <><Mark status={r.status} />{!r.status && away.has(r.employee_id) && <small className={s.muted}> leave approved</small>}</>, text: (r) => STATUS_CONFIG[r.status as AttendanceStatus]?.label || 'Not marked' }, { label: 'In', cell: (r) => r.check_in || '–' }, { label: 'Out', cell: (r) => r.check_out || '–' }, { label: 'Marked by', cell: (r) => r.marked_by || '–' }]} />
      {open && form && <Drawer title={open.employees?.name || 'Attendance'} sub={showDate(date)} onClose={() => setOpen(null)} footer={!locked && <><button type="button" className={s.btn} onClick={() => setOpen(null)}>Cancel</button><button type="button" className={`${s.btn} ${s.main}`} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button></>}>
        {fault && <Note tone="bad">{fault}</Note>}
        {locked ? <Facts items={[['Status', <Mark key="m" status={open.status} />], ['In', open.check_in], ['Out', open.check_out], ['Remarks', open.remarks]]} /> : <div className={s.form}>
          <Field label="Status" wide><select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as AttendanceStatus })}>{ALL_STATUSES.map((x) => <option key={x} value={x}>{STATUS_CONFIG[x].label}</option>)}</select></Field>
          <Field label="Time in"><input type="time" value={form.check_in} onChange={(e) => setForm({ ...form, check_in: e.target.value })} /></Field><Field label="Time out"><input type="time" value={form.check_out} onChange={(e) => setForm({ ...form, check_out: e.target.value })} /></Field>
          {open.status && <Field label="Reason for the change" hint="Kept in the corrections log" wide><input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></Field>}<Field label="Remarks" wide><input value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></Field></div>}
        <h3 className={s.h3}>History</h3>{logs.length ? <Facts items={logs.map((l) => [showTime(l.changed_at), `${STATUS_CONFIG[l.previous_status as AttendanceStatus]?.label || 'Not marked'} to ${STATUS_CONFIG[l.new_status as AttendanceStatus]?.label || l.new_status}, by ${l.changed_by}${l.reason ? `. ${l.reason}` : ''}`])} /> : <p className={s.muted}>No marks for this day yet.</p>}</Drawer>}
    </div>
  );
}

export default function AttendancePage() { const me = useMe(); return roleIn(me.role, 'HR_MANAGER', 'PROJECT_MANAGER', 'ENGINEER') || seesPay(me.role) ? <Register /> : <MyAttendance id={me.employeeId || undefined} />; }
