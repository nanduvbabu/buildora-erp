'use client';

import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { getApprovalWorkflows, saveApprovalWorkflows, type ApprovalModule, type ApprovalWorkflowStep, type ApproverType } from '@/lib/services/approvalService';
import { supabase } from '@/lib/supabase/client';
import { friendlyError, mustChange } from '@/lib/utils/errors';
import { normRole, roleLabel } from '@/lib/utils/roles';
import { askConfirm, notify } from '@/lib/ui/dialogs';
import { n } from '@/features/calc';
import { useRows, type Row } from '@/features/data';
import { DataTable, Drawer, Field, Note, rupees, Tabs, useMe } from '@/features/ui';
import s from '@/features/features.module.css';

const SIGNERS = ['PROJECT_MANAGER', 'QS', 'PURCHASE_HEAD', 'ACCOUNTS_HEAD', 'HR_MANAGER', 'DIRECTOR', 'MD', 'ADMIN'];
const DOCS: Record<string, string> = { PR: 'Purchase requests', PO: 'Purchase orders', INVOICE: 'Client bills', PAYMENT: 'Payments to vendors', VARIATION: 'Variations' };
const TABS: [ApprovalModule | 'LIMITS', string][] = [['LIMITS', 'Limits by amount'], ['LEAVE', 'Leave'], ['EXPENSE', 'Expenses'], ['PROCUREMENT', 'Purchasing extra steps']];
const NONE: Partial<Record<ApprovalModule, string>> = { LEAVE: 'No steps set. The person’s manager or HR approves alone.', EXPENSE: 'No steps set. The project manager, accounts or a director approves alone.', PROCUREMENT: 'No steps set. Purchase orders follow the limits by amount.' };

function Steps({ module }: { module: ApprovalModule }) {
  const [rows, setRows] = useState<ApprovalWorkflowStep[] | null>(null); const [saved, setSaved] = useState('[]'); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const people = useRows({ table: 'employees', select: 'id, name, status', order: 'name', asc: true });
  useEffect(() => { let live = true; getApprovalWorkflows(module).then((r) => { if (live) { setRows(r); setSaved(JSON.stringify(r)); } }).catch((e) => { if (live) { setRows([]); setError(friendlyError(e)); } }); return () => { live = false; }; }, [module]);
  if (!rows) return <p className={s.muted} role="status">Loading…</p>;
  const put = (i: number, patch: Partial<ApprovalWorkflowStep>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r))); const move = (i: number, by: number) => { const x = [...rows]; [x[i], x[i + by]] = [x[i + by], x[i]]; setRows(x); };
  const kinds: [ApproverType, string][] = module === 'PROCUREMENT' ? [['ROLE', 'A role']] : [['DIRECT_MANAGER', 'The person’s manager'], ...(module === 'EXPENSE' ? [['PROJECT_MANAGER', 'The project’s manager'] as [ApproverType, string]] : []), ['ROLE', 'A role'], ['USER', 'One named person']];
  const save = async () => {
    if (rows.some((r) => ['ROLE', 'USER'].includes(r.approver_type) && !r.approver_value)) { setError('Choose who approves in every step'); return; } if (!rows.length && !(await askConfirm('Remove all steps?', { action: 'Remove steps', danger: true, body: NONE[module] }))) return; setBusy(true); setError('');
    try { await saveApprovalWorkflows(module, rows.map((r) => ({ module, step_order: 0, approver_type: r.approver_type, approver_value: ['ROLE', 'USER'].includes(r.approver_type) ? r.approver_value : null }))); const fresh = await getApprovalWorkflows(module); setRows(fresh); setSaved(JSON.stringify(fresh)); notify('Approval steps saved'); } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); }
  };
  return (
    <section className={s.panel}>
      {error && <Note tone="bad">{error}</Note>}{!rows.length && <Note>{NONE[module]}</Note>}{module === 'PROCUREMENT' && rows.length > 0 && <Note>These steps replace the limits by amount for purchase orders.</Note>}
      {rows.map((r, i) => <div key={i} className={s.form}>
        <Field label={`Step ${i + 1}: who approves`}><select value={r.approver_type} onChange={(e) => put(i, { approver_type: e.target.value as ApproverType, approver_value: '' })}>{kinds.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        {r.approver_type === 'ROLE' ? <Field label="Role"><select value={r.approver_value ? normRole(r.approver_value) : ''} onChange={(e) => put(i, { approver_value: e.target.value })}><option value="">Choose a role</option>{[...new Set([...SIGNERS, ...(r.approver_value ? [normRole(r.approver_value)] : [])])].map((x) => <option key={x} value={x}>{roleLabel(x)}</option>)}</select></Field>
          : r.approver_type === 'USER' ? <Field label="Person"><select value={r.approver_value || ''} onChange={(e) => put(i, { approver_value: e.target.value })}><option value="">Choose a person</option>{people.rows.filter((p) => p.status === 'Active' || p.id === r.approver_value).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field> : <span />}
        <div className={s.group}><button type="button" className={s.btn} aria-label={`Move step ${i + 1} up`} disabled={!i} onClick={() => move(i, -1)}><ArrowUp size={16} aria-hidden /></button><button type="button" className={s.btn} aria-label={`Move step ${i + 1} down`} disabled={i === rows.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} aria-hidden /></button><button type="button" className={`${s.btn} ${s.danger}`} aria-label={`Remove step ${i + 1}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}><X size={16} aria-hidden /></button></div></div>)}
      <div className={s.group}><button type="button" className={s.btn} onClick={() => setRows([...rows, { module, step_order: rows.length + 1, approver_type: kinds[0][0], approver_value: '' }])}><Plus size={16} aria-hidden /> Add a step</button><button type="button" className={`${s.btn} ${s.main}`} disabled={busy || JSON.stringify(rows) === saved} onClick={() => void save()}>{busy ? 'Saving…' : 'Save steps'}</button></div>
      <p className={s.muted}>Each step needs a different person. Nobody can approve their own request.</p>
    </section>
  );
}

function Limits() {
  const rules = useRows({ table: 'approval_rules', order: 'min_amount', asc: true }), users = useRows({ table: 'app_users', select: 'id, role, status' }); const [form, setForm] = useState<Row | null>(null); const [fault, setFault] = useState(''); const [busy, setBusy] = useState(false);
  const order = Object.keys(DOCS); const rows = [...rules.rows].sort((a, b) => order.indexOf(a.doc_type) - order.indexOf(b.doc_type) || n(a.min_amount) - n(b.min_amount)); const held = new Set(users.rows.filter((u) => u.status !== 'Suspended').map((u) => normRole(u.role))); const empty = [...new Set(rows.filter((r) => r.is_active).flatMap((r) => r.approver_roles as string[]))].filter((r) => !held.has(normRole(r)));
  const next = form && rows.filter((r) => r.doc_type === form.doc_type && n(r.min_amount) > n(form.min_amount))[0]; const band = (r: Row) => (r.max_amount ? `${n(r.min_amount) < 1 ? 'Up' : `Above ${rupees(Math.floor(n(r.min_amount)))}, up`} to ${rupees(r.max_amount)}` : `Above ${rupees(Math.floor(n(r.min_amount)))}`);
  const save = async () => {
    if (!form || busy) return; const max = form.max_amount === '' || form.max_amount === null ? null : n(form.max_amount); const bad = !form.approver_roles.length ? 'Choose at least one role' : next && max === null ? 'Enter the upper limit' : max !== null && max <= n(form.min_amount) ? 'The upper limit must be more than the lower one' : next?.max_amount && max! >= n(next.max_amount) ? `Stay below ${rupees(next.max_amount)}, the limit of the next band` : ''; setFault(bad); if (bad) return; setBusy(true);
    try { if (next && max !== n(rows.find((r) => r.id === form.id)?.max_amount)) await mustChange(supabase.from('approval_rules').update({ min_amount: max! + 0.01 }).eq('id', next.id).select('id')); await mustChange(supabase.from('approval_rules').update({ approver_roles: form.approver_roles, max_amount: max, overrun_escalate: form.overrun_escalate }).eq('id', form.id).select('id')); notify('Limit saved'); setForm(null); await rules.reload(); } catch (e) { setFault(friendlyError(e)); } finally { setBusy(false); }
  };
  if (rules.loading) return <p className={s.muted} role="status">Loading…</p>;
  return <>
    {(rules.error || users.error) && <Note tone="bad">{rules.error || users.error}</Note>}
    {!users.loading && !users.error && empty.length > 0 && <Note tone="warn">No one has the role {empty.map((r) => roleLabel(r)).join(', ')}. Until someone does, only an administrator can give that approval.</Note>}
    <DataTable label="Limits by amount" rows={rows} onOpen={(r) => { setFault(''); setForm({ ...r, approver_roles: r.approver_roles.map((x: string) => normRole(x)), max_amount: r.max_amount ?? '' }); }} empty="No limits are set." cols={[{ label: 'Document', cell: (r) => DOCS[r.doc_type] || r.doc_type }, { label: 'Amount', cell: band }, { label: 'Everyone here must approve', cell: (r) => r.approver_roles.map((x: string) => roleLabel(x)).join(', ') }, { label: 'Over budget', cell: (r) => (r.overrun_escalate && r.max_amount ? 'Goes one level up' : 'No change') }]} />
    {form && <Drawer title={DOCS[form.doc_type] || form.doc_type} sub={band(rows.find((r) => r.id === form.id) || form)} onClose={() => setForm(null)} footer={<><button type="button" className={s.btn} onClick={() => setForm(null)}>Cancel</button><button type="button" className={`${s.btn} ${s.main}`} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button></>}>
      {fault && <Note tone="bad">{fault}</Note>}
      {next && <Field label="Up to this amount (₹)" hint="The next band starts right above it"><input type="number" min={1} value={form.max_amount} onChange={(e) => setForm({ ...form, max_amount: e.target.value })} /></Field>}
      <fieldset className={s.stackList} style={{ border: 0, gap: 8 }}><legend className={s.h3}>Who must approve</legend>{[...new Set([...SIGNERS, ...form.approver_roles])].map((x: string) => <label key={x} className={s.check}><input type="checkbox" checked={form.approver_roles.includes(x)} onChange={(e) => setForm({ ...form, approver_roles: e.target.checked ? [...form.approver_roles, x] : form.approver_roles.filter((y: string) => y !== x) })} /> {roleLabel(x)}</label>)}</fieldset>
      {form.max_amount !== '' && <label className={s.check}><input type="checkbox" checked={!!form.overrun_escalate} onChange={(e) => setForm({ ...form, overrun_escalate: e.target.checked })} /> Send it one level up when it goes over the budget</label>}</Drawer>}
  </>;
}

export default function ApprovalsPage() {
  const me = useMe(); const [tab, setTab] = useState<ApprovalModule | 'LIMITS'>('LIMITS');
  if (!me.admin) return <div className={s.page}><PageHeader group="Administration" title="Approval steps" /><Note>Only administrators can change who approves what.</Note></div>;
  return <div className={s.page}><PageHeader group="Administration" title="Approval steps" help="Who has to approve what, and up to which amount." /><Tabs label="Approval steps" value={tab} onChange={setTab} items={TABS} />{tab === 'LIMITS' ? <Limits /> : <Steps key={tab} module={tab} />}</div>;
}
