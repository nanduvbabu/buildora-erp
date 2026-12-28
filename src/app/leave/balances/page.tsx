'use client';

import { useState } from 'react';
import { PageHeader } from '@/components/ui/PageHeader';
import { createLeaveBalance, updateLeaveBalance } from '@/lib/services/leaveBalancesService';
import { exportToCSV } from '@/lib/utils/csvExport';
import { friendlyError } from '@/lib/utils/errors';
import { roleIn } from '@/lib/utils/roles';
import { askConfirm, notify, showError } from '@/lib/ui/dialogs';
import { n } from '@/features/calc';
import { insertRows, useRows, type Row } from '@/features/data';
import { DataTable, Drawer, Field, Kpis, Note, useMe } from '@/features/ui';
import s from '@/features/features.module.css';

const KINDS = [['annual', 'Annual'], ['sick', 'Sick'], ['casual', 'Casual']] as const; const START: Row = { annual_total: 14, sick_total: 7, casual_total: 7 };

export default function LeaveBalancesPage() {
  const me = useMe(); const hr = roleIn(me.role, 'HR_MANAGER'); const now = new Date().getFullYear(); const [year, setYear] = useState(now); const rows = useRows({ table: 'leave_balances', select: '*, employees(name, department)', eq: { year: String(year) } }), people = useRows({ table: 'employees', select: 'id, name, status', order: 'name', asc: true, skip: !hr }); const [form, setForm] = useState<Row | null>(null); const [fault, setFault] = useState(''); const [busy, setBusy] = useState(false);
  const left = (r: Row, k: string) => n(r[`${k}_total`]) - n(r[`${k}_used`]); const missing = people.rows.filter((p) => p.status === 'Active' && !rows.rows.some((r) => r.employee_id === p.id)); const list = [...rows.rows].sort((a, b) => String(a.employees?.name).localeCompare(String(b.employees?.name)));
  const save = async () => { if (!form || busy) return; const bad = !form.employee_id ? 'Choose the employee' : KINDS.some(([k]) => !/^\d{1,3}$/.test(String(form[`${k}_total`]))) ? 'Enter whole days, 0 or more' : ''; setFault(bad); if (bad) return; setBusy(true); const b = Object.fromEntries(KINDS.map(([k]) => [`${k}_total`, n(form[`${k}_total`])])); try { await (form.id ? updateLeaveBalance(form.id, b) : createLeaveBalance({ ...b, employee_id: form.employee_id, year })); notify('Leave days saved'); setForm(null); await rows.reload(); } catch (e) { setFault(friendlyError(e)); } finally { setBusy(false); } };
  const fill = async () => { if (!(await askConfirm(`Give ${missing.length} ${missing.length === 1 ? 'person' : 'people'} their leave for ${year}?`, { action: 'Give leave', body: `${START.annual_total} annual, ${START.sick_total} sick and ${START.casual_total} casual days each. You can change anyone afterwards.` }))) return; setBusy(true); try { await insertRows('leave_balances', missing.map((p) => ({ employee_id: p.id, year, ...START }))); notify('Leave days added'); await rows.reload(); } catch (e) { showError(e, 'Leave days were not added'); } finally { setBusy(false); } };
  return (
    <div className={s.page}>
      <PageHeader group="People" title="Leave balances" help="Days allowed, used and left. Approved leave is taken off by itself." actions={hr && missing.length > 0 && !rows.loading && !rows.error && <button type="button" className={`${s.btn} ${s.main}`} disabled={busy} onClick={() => void fill()}>Give leave to {missing.length} without a balance</button>} />
      {(rows.error || people.error) && <Note tone="bad">{rows.error || people.error}</Note>}
      {rows.rows.length > 1 && <Kpis items={[{ label: 'People with a balance', value: rows.rows.length }, ...KINDS.map(([k, l]) => ({ label: `${l} days left`, value: rows.rows.reduce((a, r) => a + left(r, k), 0) }))]} />}
      <DataTable label="Leave balances" loading={rows.loading} rows={list} lead={<select className={`${s.input} ${s.auto}`} aria-label="Year" value={year} onChange={(e) => setYear(Number(e.target.value))}>{[now - 1, now, now + 1].map((y) => <option key={y}>{y}</option>)}</select>}
        tools={(shown) => <button type="button" className={s.btn} disabled={!shown.length} onClick={() => exportToCSV(`leave-balances-${year}`, ['Employee', 'Department', 'Year', ...KINDS.flatMap(([, l]) => [`${l} allowed`, `${l} used`, `${l} left`])], shown.map((r) => [r.employees?.name || '', r.employees?.department || '', year, ...KINDS.flatMap(([k]) => [n(r[`${k}_total`]), n(r[`${k}_used`]), left(r, k)])]))}>Export CSV</button>} onOpen={hr ? (r) => { setFault(''); setForm(r); } : undefined} empty={`No leave balances for ${year}.`} cols={[{ label: 'Employee', cell: (r) => r.employees?.name || 'Former employee' }, { label: 'Department', cell: (r) => r.employees?.department || '–' }, ...KINDS.map(([k, l]) => ({ label: `${l} left`, right: true, cell: (r: Row) => <><strong>{left(r, k)}</strong> <small className={s.muted}>of {n(r[`${k}_total`])}</small></> }))]} />
      {form && <Drawer title={form.employees?.name || 'Leave days'} sub={String(year)} onClose={() => setForm(null)} footer={<><button type="button" className={s.btn} onClick={() => setForm(null)}>Cancel</button><button type="button" className={`${s.btn} ${s.main}`} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button></>}>
        {fault && <Note tone="bad">{fault}</Note>}<div className={s.form}>{KINDS.map(([k, l]) => <Field key={k} label={`${l} days allowed`} hint={`${n(form[`${k}_used`])} used`}><input type="number" min={0} max={365} value={form[`${k}_total`]} onChange={(e) => setForm({ ...form, [`${k}_total`]: e.target.value })} /></Field>)}</div></Drawer>}
    </div>
  );
}
