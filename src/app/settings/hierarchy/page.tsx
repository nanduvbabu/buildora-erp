'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { supabase } from '@/lib/supabase/client';
import { friendlyError, mustChange } from '@/lib/utils/errors';
import { askConfirm, notify, showError } from '@/lib/ui/dialogs';
import { insertRow, useRows, type Row } from '@/features/data';
import { DataTable, Drawer, Field, Note, Tabs, useMe } from '@/features/ui';
import s from '@/features/features.module.css';

export default function DepartmentsPage() {
  const me = useMe(); const [tab, setTab] = useState<'departments' | 'job_roles'>('departments'); const deps = useRows({ table: 'departments', order: 'name', asc: true }), jobs = useRows({ table: 'job_roles', order: 'name', asc: true }), people = useRows({ table: 'employees', select: 'id, role, department, status' }); const [form, setForm] = useState<Row | null>(null); const [fault, setFault] = useState(''); const [busy, setBusy] = useState(false);
  if (!me.admin) return <div className={s.page}><PageHeader group="Administration" title="Departments & titles" /><Note>Only administrators can change these lists.</Note></div>;
  const isDep = tab === 'departments'; const list = isDep ? deps : jobs; const using = (r: Row) => people.rows.filter((p) => p.status === 'Active' && (isDep ? p.department : p.role) === r.name).length; const depName = (id: string) => deps.rows.find((d) => d.id === id)?.name || '–';
  const save = async () => {
    if (!form || busy) return; const name = String(form.name || '').trim(); const bad = !name ? 'Enter a name' : list.rows.some((r) => r.id !== form.id && r.name.toLowerCase() === name.toLowerCase()) ? 'This name is already in the list' : !isDep && !form.department_id ? 'Choose the department' : ''; setFault(bad); if (bad) return; setBusy(true); const b: Row = { name, description: String(form.description || '').trim() || null, ...(isDep ? {} : { department_id: form.department_id }) };
    try { if (form.id) { const old = list.rows.find((r) => r.id === form.id)?.name; await mustChange(supabase.from(tab).update(b).eq('id', form.id).select('id')); if (old && old !== name) { const { error } = await supabase.from('employees').update(isDep ? { department: name } : { role: name }).eq(isDep ? 'department' : 'role', old); if (error) throw error; } } else await insertRow(tab, b); notify('Saved'); setForm(null); await Promise.all([deps.reload(), jobs.reload(), people.reload()]); } catch (e) { setFault(friendlyError(e)); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!form?.id) return; const used = using(form), titles = isDep ? jobs.rows.filter((j) => j.department_id === form.id).length : 0; if (used || titles) { setFault(used ? `${used} active ${used === 1 ? 'person has' : 'people have'} this ${isDep ? 'department' : 'job title'}. Move them first.` : `${titles} job ${titles === 1 ? 'title belongs' : 'titles belong'} to this department. Move or delete them first.`); return; }
    if (!(await askConfirm(`Delete ${form.name}?`, { action: 'Delete', danger: true }))) return; try { await mustChange(supabase.from(tab).delete().eq('id', form.id).select('id')); notify('Deleted'); setForm(null); await list.reload(); } catch (e) { showError(e, 'It was not deleted'); }
  };
  return (
    <div className={s.page}>
      <PageHeader group="Administration" title="Departments & titles" help="The lists used for employees." actions={<button type="button" className={`${s.btn} ${s.main}`} onClick={() => { setFault(''); setForm({ name: '', description: '', department_id: '' }); }}><Plus size={16} aria-hidden /> {isDep ? 'New department' : 'New job title'}</button>} />
      {(list.error || people.error) && <Note tone="bad">{list.error || people.error}</Note>}
      <Tabs label="Lists" value={tab} onChange={setTab} items={[['departments', 'Departments'], ['job_roles', 'Job titles']]} />
      {list.loading ? <p className={s.muted} role="status">Loading…</p> : <DataTable label={isDep ? 'Departments' : 'Job titles'} rows={list.rows} onOpen={(r) => { setFault(''); setForm(r); }} empty="Nothing here yet." cols={[{ label: 'Name', cell: (r) => r.name }, isDep ? { label: 'Job titles', right: true, cell: (r) => jobs.rows.filter((j) => j.department_id === r.id).length } : { label: 'Department', cell: (r) => depName(r.department_id) }, { label: 'People', right: true, cell: using }, { label: 'Note', cell: (r) => r.description || '–' }]} />}
      {form && <Drawer title={form.id ? form.name : isDep ? 'New department' : 'New job title'} onClose={() => setForm(null)} footer={<>{form.id && <button type="button" className={`${s.btn} ${s.danger}`} onClick={() => void remove()}>Delete</button>}<button type="button" className={s.btn} onClick={() => setForm(null)}>Cancel</button><button type="button" className={`${s.btn} ${s.main}`} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button></>}>
        {fault && <Note tone="bad">{fault}</Note>}<div className={s.form}><Field label="Name" hint={form.id ? 'Employees who have it get the new name' : undefined} wide><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>{!isDep && <Field label="Department" wide><select value={form.department_id || ''} onChange={(e) => setForm({ ...form, department_id: e.target.value })}><option value="">Choose a department</option>{deps.rows.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>}<Field label="Note" wide><input value={form.description || ''} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field></div></Drawer>}
    </div>
  );
}
