'use client';

import { useEffect, useState } from 'react';
import { Paperclip, Plus } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { createExpense, deleteExpense, EXPENSE_CATEGORIES, EXPENSE_STATUSES, getExpenses, updateExpense, updateExpenseStatus, uploadReceipt, type Expense } from '@/lib/services/financeService';
import { exportToCSV } from '@/lib/utils/csvExport';
import { todayLocal } from '@/lib/utils/dates';
import { friendlyError } from '@/lib/utils/errors';
import { roleIn } from '@/lib/utils/roles';
import { fileProblem, openFile } from '@/lib/utils/storage';
import { askConfirm, notify, showError } from '@/lib/ui/dialogs';
import { useRows, type Row } from '@/features/data';
import { usePerm } from '@/features/perm';
import { DataTable, Drawer, Facts, Field, Kpis, Note, rupees, showDate, useMe } from '@/features/ui';
import { useOpenNew } from '@/lib/ui/useOpenNew';
import s from '@/features/features.module.css';

type Form = { id?: string; title: string; amount: string; category: string; project_id: string; cost_code_id: string; date: string; submitted_by: string; notes: string; receipt_url: string };
const n = (v: unknown) => Number(v || 0);
const total = (r: Expense[]) => r.reduce((a, e) => a + n(e.amount), 0);

export default function ExpensesPage() {
  const me = useMe(); const perm = usePerm('Finance'); const accounts = roleIn(me.role, 'ACCOUNTS_HEAD'); const approver = accounts || roleIn(me.role, 'PROJECT_MANAGER', 'DIRECTOR', 'MD');
  const projects = useRows({ table: 'projects', select: 'id, name', order: 'name', asc: true });
  const people = useRows({ table: 'employees', select: 'id, name', order: 'name', asc: true });
  const codes = useRows({ table: 'cost_codes', select: 'id, code, name', order: 'code', asc: true, eq: { is_active: 'true' } });
  const [rows, setRows] = useState<Expense[] | null>(null); const [error, setError] = useState('');
  const [open, setOpen] = useState<Expense | null>(null); const [form, setForm] = useState<Form | null>(null); const [file, setFile] = useState<File | null>(null); const [busy, setBusy] = useState(false);
  const load = async () => { try { setRows(await getExpenses()); setError(''); } catch (e) { setRows([]); setError(friendlyError(e)); } };
  useEffect(() => { queueMicrotask(() => void load()); }, []);

  const month = todayLocal().slice(0, 7); const all = rows || []; const own = (e: Expense) => !!me.employeeId && e.submitted_by === me.employeeId;

  const edit = (e?: Expense) => { setFile(null); setOpen(null); setForm(e ? { id: e.id, title: e.title, amount: String(e.amount), category: e.category, project_id: e.project_id || '', cost_code_id: e.cost_code_id || '', date: e.date, submitted_by: e.submitted_by || '', notes: e.notes || '', receipt_url: e.receipt_url || '' } : { title: '', amount: '', category: 'Materials', project_id: '', cost_code_id: '', date: todayLocal(), submitted_by: me.employeeId || '', notes: '', receipt_url: '' }); };
  useOpenNew(() => edit(), me.write && !!perm.create);
  const save = async () => {
    if (!form || busy) return; const bad = !form.title.trim() ? 'Say what the money was spent on' : !(n(form.amount) > 0) ? 'Enter the amount' : !form.date ? 'Enter the date' : form.date > todayLocal() ? 'The date cannot be in the future' : file ? fileProblem(file) : ''; if (bad) return notify(bad, 'bad');
    setBusy(true);
    try {
      const receipt_url = file ? await uploadReceipt(file) : form.receipt_url || null;
      const body = { title: form.title.trim(), amount: n(form.amount), category: form.category, project_id: (form.project_id || null) as string, cost_code_id: form.cost_code_id || null, date: form.date, submitted_by: form.submitted_by || null, notes: form.notes.trim() || null, receipt_url };
      if (form.id) await updateExpense(form.id, body); else await createExpense(body); notify(form.id ? 'Expense updated' : 'Expense sent for approval'); setForm(null); await load();
    } catch (e) { showError(e, 'The expense was not saved'); } finally { setBusy(false); }
  };
  const move = async (e: Expense, next: string, label: string) => {
    if (busy || (next === 'Rejected' && !(await askConfirm(`Reject “${e.title}”?`, { action: 'Reject', danger: true, body: `${rupees(e.amount)} from ${e.employees?.name || 'an employee'}.` })))) return; setBusy(true);
    try { const got = await updateExpenseStatus(e.id!, next); notify(got === next ? `“${e.title}” is now ${next.toLowerCase()}` : 'Your approval is saved', 'good', got === next ? undefined : 'It now goes to the next approver.'); setOpen(null); window.dispatchEvent(new Event('buildora:changed')); await load(); } catch (x) { showError(x, `Could not ${label.toLowerCase()}`); } finally { setBusy(false); }
  };
  const remove = async (e: Expense) => { if (!(await askConfirm(`Delete “${e.title}”?`, { action: 'Delete', danger: true, body: 'This cannot be undone.' }))) return; try { await deleteExpense(e.id!); setOpen(null); notify('Expense deleted'); await load(); } catch (x) { showError(x, 'The expense was not deleted'); } };
  const moves = (e: Expense): [string, string][] => (e.status === 'Pending' ? (approver && !own(e) ? [['Approved', 'Approve'], ['Rejected', 'Reject']] : []) : e.status === 'Approved' ? (accounts ? [['Paid', 'Mark as paid']] : []) : e.status === 'Rejected' ? (own(e) || accounts ? [['Pending', 'Send again']] : []) : []);

  return (
    <div className={s.page}>
      <PageHeader group="Finance" title="Expenses" help="Bills and small spends. Approved amounts are added to the project cost." actions={me.write && perm.create && <button type="button" className={`${s.btn} ${s.main}`} onClick={() => edit()}><Plus size={16} aria-hidden /> New expense</button>} />
      {error && <Note tone="bad">{error}</Note>}
      {rows && <Kpis items={[{ label: 'Waiting for approval', value: rupees(total(all.filter((e) => e.status === 'Pending'))), meta: `${all.filter((e) => e.status === 'Pending').length} claims` }, { label: 'Approved, not paid', value: rupees(total(all.filter((e) => e.status === 'Approved'))) }, { label: 'This month', value: rupees(total(all.filter((e) => e.date.startsWith(month) && e.status !== 'Rejected'))) }, { label: 'All approved spending', value: rupees(total(all.filter((e) => ['Approved', 'Paid'].includes(e.status)))) }]} />}
      <DataTable label="Expenses" loading={!rows} rows={all as unknown as Row[]}
        tools={(shown) => <button type="button" className={s.btn} disabled={!shown.length} onClick={() => exportToCSV('expenses', ['Date', 'Expense', 'Category', 'Project', 'By', 'Status', 'Amount'], shown.map((e) => [e.date, e.title, e.category, e.projects?.name || (e.project_id ? 'Another project' : 'Head office'), e.employees?.name || '', e.status, n(e.amount)]))}>Export CSV</button>} onOpen={(r) => setOpen(r as unknown as Expense)} empty="No expenses yet." cols={[{ label: 'Expense', cell: (r) => <>{r.title}{r.receipt_url && <Paperclip size={13} aria-label="Has a receipt" style={{ marginLeft: 6 }} />}</> }, { label: 'Date', cell: (r) => showDate(r.date) }, { label: 'Project', cell: (r) => r.projects?.name || (r.project_id ? 'Another project' : 'Head office') }, { label: 'Category', cell: (r) => r.category }, { label: 'By', cell: (r) => r.employees?.name || 'Not set' }, { label: 'Amount', right: true, cell: (r) => <b>{rupees(r.amount)}</b> }, { label: 'Status', cell: (r) => <StatusBadge status={r.status} /> }]} />
      {open && (
        <Drawer title={open.title} sub={<StatusBadge status={open.status} />} onClose={() => setOpen(null)} footer={<>
          {(accounts && open.status !== 'Paid') || (own(open) && open.status === 'Pending') ? <button type="button" className={`${s.btn} ${s.danger}`} onClick={() => void remove(open)}>Delete</button> : null}
          {['Pending', 'Rejected'].includes(open.status) && (own(open) || accounts) && <button type="button" className={s.btn} onClick={() => edit(open)}>Edit</button>}
          {[...moves(open)].reverse().map(([k, l]) => <button key={k} type="button" disabled={busy} className={`${s.btn} ${k === 'Rejected' ? s.danger : s.main}`} onClick={() => void move(open, k, l)}>{l}</button>)}
        </>}>
          {open.status === 'Pending' && own(open) && <Note>This is your own claim, so another person must approve it.</Note>}
          <Facts items={[['Amount', rupees(open.amount, 2)], ['Date', showDate(open.date)], ['Category', open.category], ['Project', open.projects?.name || (open.project_id ? 'Another project' : 'Head office')], ['Cost code', codes.rows.find((c) => c.id === open.cost_code_id)?.name], ['Claimed by', open.employees?.name || 'Not set'], ['Notes', open.notes]]} />
          {open.receipt_url ? <div><button type="button" className={s.btn} onClick={() => void openFile('receipts', open.receipt_url!)}><Paperclip size={16} aria-hidden /> Open receipt</button></div> : <p className={s.muted}>No receipt attached.</p>}
        </Drawer>
      )}
      {form && (
        <Drawer title={form.id ? 'Edit expense' : 'New expense'} onClose={() => setForm(null)} footer={<><button type="button" className={s.btn} onClick={() => setForm(null)}>Cancel</button><button type="button" className={`${s.btn} ${s.main}`} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : form.id ? 'Save changes' : 'Send for approval'}</button></>}>
          <div className={s.form}>
            <Field label="What was it for" wide><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
            <Field label="Amount (₹)"><input type="number" min="0" step="0.01" inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
            <Field label="Date"><input type="date" max={todayLocal()} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
            <Field label="Category"><select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
            <Field label="Charge to"><select value={form.project_id} onChange={(e) => setForm({ ...form, project_id: e.target.value })}><option value="">Head office (no project)</option>{projects.rows.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
            <Field label="Cost code" hint="Puts the cost on the right budget line"><select value={form.cost_code_id} onChange={(e) => setForm({ ...form, cost_code_id: e.target.value })}><option value="">Not decided</option>{codes.rows.map((c) => <option key={c.id} value={c.id}>{c.code} {c.name}</option>)}</select></Field>
            {(accounts || roleIn(me.role, 'PROJECT_MANAGER')) && <Field label="Claimed by"><select value={form.submitted_by} onChange={(e) => setForm({ ...form, submitted_by: e.target.value })}><option value="">Me</option>{people.rows.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>}
            <Field label="Receipt" hint={form.receipt_url && !file ? 'A receipt is already attached. Choose a file to replace it.' : 'Photo or PDF, up to 10 MB'} wide><input type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} /></Field>
            <Field label="Notes" wide><textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
          </div>
        </Drawer>
      )}
    </div>
  );
}
