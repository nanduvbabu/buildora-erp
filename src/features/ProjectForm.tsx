'use client';
import { useId, useState } from 'react';
import { PROJECT_STATUSES, type Project } from '@/lib/services/projectService';
import { useRows } from './data';
import { n } from './calc';
import { Drawer, Field, Note, useMe } from './ui';
import s from './features.module.css';

export type ProjectValues = { name: string; client_id: string; status: string; contract_type: string; contract_value: string; retention_pct: string; budget: string; location: string; start_date: string; end_date: string; manager_id: string; completion_pct: string; description: string };
export const projectValues = (p?: Partial<Project> & { contract_type?: string } | null): ProjectValues => ({ name: p?.name || '', client_id: p?.client_id || '', status: p?.status || 'Planning', contract_type: p?.contract_type || 'unit_rate', contract_value: p?.contract_value ? String(p.contract_value) : '', retention_pct: String(p?.retention_pct ?? 5), budget: p?.budget ? String(p.budget) : '', location: p?.location || '', start_date: p?.start_date || '', end_date: p?.end_date || '', manager_id: p?.manager_id || '', completion_pct: String(p?.completion_pct ?? 0), description: p?.description || '' });
export function projectFaults(v: ProjectValues): string[] {
  return [!v.name.trim() && 'Give the project a name', v.start_date && v.end_date && v.end_date < v.start_date && 'The end date is before the start date', n(v.contract_value) < 0 && 'The contract value cannot be negative', n(v.budget) < 0 && 'The budget cannot be negative', (n(v.retention_pct) < 0 || n(v.retention_pct) > 20) && 'Retention must be between 0 and 20%', (n(v.completion_pct) < 0 || n(v.completion_pct) > 100) && 'Progress must be between 0 and 100%'].filter(Boolean) as string[];
}
/** What is written to the database. Money fields are left out for people who cannot see them. */
export function projectBody(v: ProjectValues, clientName: string | undefined, money: boolean): Partial<Project> {
  return { name: v.name.trim(), client: clientName || null, client_id: v.client_id || null, status: v.status, location: v.location.trim() || null, start_date: v.start_date || null, end_date: v.end_date || null, manager_id: v.manager_id || null, description: v.description.trim() || null, completion_pct: Math.round(n(v.completion_pct)), ...(money ? { contract_type: v.contract_type, contract_value: n(v.contract_value), retention_pct: n(v.retention_pct), budget: n(v.budget) } : {}) } as Partial<Project>;
}

/** Add or change one project, in a pop-up. */
export function ProjectForm({ title, start, onSave, onCancel, action, taskHint }: { title: string; start: ProjectValues; onSave: (v: ProjectValues, clientName?: string) => Promise<void>; onCancel: () => void; action: string; taskHint?: string }) {
  const id = useId(); const { money } = useMe(); const clients = useRows({ table: 'clients', select: 'id, name, status', order: 'name', asc: true }); const people = useRows({ table: 'employees', select: 'id, name, status', order: 'name', asc: true });
  const [v, setV] = useState(start); const [errs, setErrs] = useState<string[]>([]); const [busy, setBusy] = useState(false); const put = (k: keyof ProjectValues) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const save = async () => { const f = projectFaults(v); setErrs(f); if (f.length || busy) return; setBusy(true); try { await onSave(v, clients.rows.find((c) => c.id === v.client_id)?.name); } catch (e) { setErrs([(e as Error).message]); setBusy(false); } };
  return (
    <Drawer title={title} onClose={onCancel} footer={<><button type="button" className={s.btn} onClick={onCancel}>Cancel</button><button type="submit" form={id} className={`${s.btn} ${s.main}`} disabled={busy}>{busy ? 'Saving…' : action}</button></>}>
    <form id={id} className={s.stackList} onSubmit={(e) => { e.preventDefault(); void save(); }} noValidate>
      {errs.length > 0 && <Note tone="bad">{errs.length === 1 ? errs[0] : <ul>{errs.map((e) => <li key={e}>{e}</li>)}</ul>}</Note>}
      <section className={s.formSection}><h3 className={s.h3}>Project</h3>
      <div className={s.form}>
        <Field label="Project name" wide><input value={v.name} onChange={put('name')} maxLength={160} /></Field>
        <Field label="Client" hint={clients.rows.length ? undefined : 'Add clients on the Clients page'}><select value={v.client_id} onChange={put('client_id')}><option value="">Not decided</option>{clients.rows.filter((c) => c.status !== 'Inactive' || c.id === v.client_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Site location"><input value={v.location} onChange={put('location')} /></Field>
        <Field label="Project manager" hint="They are added to the project team"><select value={v.manager_id} onChange={put('manager_id')}><option value="">Not decided</option>{people.rows.filter((p) => p.status === 'Active' || p.id === v.manager_id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        <Field label="Status"><select value={v.status} onChange={put('status')}>{PROJECT_STATUSES.map((x) => <option key={x}>{x}</option>)}</select></Field>
        <Field label="Start date"><input type="date" value={v.start_date} onChange={put('start_date')} /></Field>
        <Field label="End date"><input type="date" value={v.end_date} min={v.start_date || undefined} onChange={put('end_date')} /></Field>
        <Field label="Progress (%)" hint={taskHint || 'Used on every page and dashboard'}><input type="number" min="0" max="100" value={v.completion_pct} onChange={put('completion_pct')} /></Field>
      </div></section>
      {money && <section className={s.formSection}><h3 className={s.h3}>Contract and budget</h3>
        <div className={s.form}>
          <Field label="Type of contract"><select value={v.contract_type} onChange={put('contract_type')}><option value="unit_rate">Item rate (BOQ)</option><option value="lump_sum">Lump sum</option><option value="cost_plus">Cost plus</option></select></Field>
          <Field label="Contract value before GST (₹)"><input type="number" min="0" step="0.01" inputMode="decimal" value={v.contract_value} onChange={put('contract_value')} /></Field>
          <Field label="Retention held by client (%)"><input type="number" min="0" max="20" step="0.5" value={v.retention_pct} onChange={put('retention_pct')} /></Field>
          <Field label="Cost budget (₹)" hint="What you plan to spend. Fill it line by line from the BOQ page."><input type="number" min="0" step="0.01" inputMode="decimal" value={v.budget} onChange={put('budget')} /></Field>
        </div></section>}
      <Field label="Notes" wide><textarea value={v.description} onChange={put('description')} /></Field>
    </form></Drawer>
  );
}
