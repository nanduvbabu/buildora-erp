'use client';

import { useCallback, useEffect, useState } from 'react';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { getAllAuditLogs, STATUS_CONFIG, type AttendanceStatus, type AuditLogEntry } from '@/lib/services/attendanceService';
import { exportToCSV } from '@/lib/utils/csvExport';
import { friendlyError } from '@/lib/utils/errors';
import { addDays, today } from '@/features/calc';
import type { Row } from '@/features/data';
import { DataTable, Kpis, Note, showDate, showTime } from '@/features/ui';
import s from '@/features/features.module.css';

const word = (v?: string | null) => STATUS_CONFIG[v as AttendanceStatus]?.label || v || 'Not marked';
const Mark = ({ v }: { v?: string | null }) => { const c = STATUS_CONFIG[v as AttendanceStatus]; return <StatusBadge status={c?.label || v || 'Not marked'} variant={c?.tone || 'neutral'} />; };

export default function CorrectionsPage() {
  const [rows, setRows] = useState<AuditLogEntry[] | null>(null); const [error, setError] = useState(''); const [from, setFrom] = useState(addDays(today(), -30)); const [to, setTo] = useState(today()); const [first, setFirst] = useState(false);
  const load = useCallback(async () => { try { setRows(await getAllAuditLogs({ startDate: from || undefined, endDate: to || undefined })); setError(''); } catch (e) { setRows([]); setError(friendlyError(e)); } }, [from, to]); useEffect(() => { queueMicrotask(() => void load()); }, [load]);
  const all = rows || []; const changes = all.filter((r) => r.previous_status && r.previous_status !== r.new_status); const shown = first ? all : changes;
  return (
    <div className={s.page}>
      <PageHeader group="People" title="Attendance corrections" help="Every mark that was changed, who changed it and why." />
      {error && <Note tone="bad">{error}</Note>}
      {rows && !error && <Kpis items={[{ label: 'Marks changed', value: changes.length }, { label: 'People affected', value: new Set(changes.map((r) => r.employee_id)).size }, { label: 'Changed without a reason', value: changes.filter((r) => !r.reason).length }]} />}
      <DataTable label="Corrections" loading={!rows} rows={shown as unknown as Row[]} lead={<><input className={`${s.input} ${s.auto}`} type="date" aria-label="From" value={from} onChange={(e) => setFrom(e.target.value)} /><input className={`${s.input} ${s.auto}`} type="date" aria-label="To" min={from} value={to} onChange={(e) => setTo(e.target.value)} /><label className={s.check}><input type="checkbox" checked={first} onChange={(e) => setFirst(e.target.checked)} /> Show first marks too</label></>}
        tools={(shown) => <button type="button" className={s.btn} disabled={!shown.length} onClick={() => exportToCSV('attendance-corrections', ['Changed at', 'Employee', 'Attendance date', 'From', 'To', 'Changed by', 'Reason', 'Remarks'], shown.map((r) => [showTime(r.changed_at), r.employees?.name || '', r.date, r.previous_status || 'Not marked', r.new_status, r.changed_by, r.reason || '', r.remarks || '']))}>Export CSV</button>} empty="No marks were changed in these dates." cols={[{ label: 'Employee', cell: (r) => r.employees?.name || 'Former employee' }, { label: 'Day', cell: (r) => showDate(r.date) }, { label: 'From', cell: (r) => <Mark v={r.previous_status} />, text: (r) => word(r.previous_status) }, { label: 'To', cell: (r) => <Mark v={r.new_status} />, text: (r) => word(r.new_status) }, { label: 'Changed by', cell: (r) => <>{r.changed_by}<br /><small className={s.muted}>{showTime(r.changed_at)}</small></> }, { label: 'Reason', cell: (r) => r.reason || '–' }]} />
    </div>
  );
}
