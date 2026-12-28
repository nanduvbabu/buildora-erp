'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { assignShift, createShift, deleteEmployeeShift, deleteShift, updateEmployeeShift, updateShift } from '@/lib/services/shiftService';
import { friendlyError } from '@/lib/utils/errors';
import { roleIn } from '@/lib/utils/roles';
import { askConfirm, notify, showError } from '@/lib/ui/dialogs';
import { today } from '@/features/calc';
import { useRows, type Row } from '@/features/data';
import { DataTable, Drawer, Field, Note, showDate, Tabs, useMe } from '@/features/ui';
import s from '@/features/features.module.css';

const hours = (r: Row) => { const at = (v: string) => { const [h, m] = v.split(':').map(Number); return h * 60 + m; }; return Math.round(((at(r.end_time) - at(r.start_time) + 1440) % 1440) / 6) / 10; };
type Form = { of: 'shift' | 'person'; id?: string; name: string; start_time: string; end_time: string; employee_id: string; shift_id: string; effective_from: string };

export default function ShiftsPage() {
  const me = useMe(); const may = roleIn(me.role, 'HR_MANAGER', 'PROJECT_MANAGER'); const [tab, setTab] = useState<'people' | 'shifts'>('people'); const shifts = useRows({ table: 'shifts', order: 'start_time', asc: true }), given = useRows({ table: 'employee_shifts', select: '*, shifts(*), employees(name, role)', order: 'effective_from' }), people = useRows({ table: 'employees', select: 'id, name, status', order: 'name', asc: true });
  const [form, setForm] = useState<Form | null>(null); const [fault, setFault] = useState(''); const [busy, setBusy] = useState(false); const blank = { name: '', start_time: '08:00', end_time: '17:00', employee_id: '', shift_id: shifts.rows[0]?.id || '', effective_from: today() }; const error = shifts.error || given.error || people.error;
  const save = async () => {
    if (!form || busy) return; const bad = form.of === 'shift' ? (!form.name.trim() ? 'Name the shift' : !form.start_time || !form.end_time || form.start_time === form.end_time ? 'Enter a different start and end time' : '') : !form.employee_id ? 'Choose the employee' : !form.shift_id ? 'Choose the shift' : !form.effective_from ? 'Choose the first day' : given.rows.some((g) => g.id !== form.id && g.employee_id === form.employee_id && g.effective_from === form.effective_from) ? 'This person already has a shift that starts on this day' : ''; setFault(bad); if (bad) return; setBusy(true);
    try { if (form.of === 'shift') { const b = { name: form.name.trim(), start_time: form.start_time, end_time: form.end_time }; await (form.id ? updateShift(form.id, b) : createShift(b)); await shifts.reload(); } else { const b = { employee_id: form.employee_id, shift_id: form.shift_id, effective_from: form.effective_from }; await (form.id ? updateEmployeeShift(form.id, b) : assignShift(b)); } await given.reload(); notify('Saved'); setForm(null); } catch (e) { setFault(friendlyError(e)); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!form?.id) return; const used = given.rows.filter((g) => g.shift_id === form.id).length; if (form.of === 'shift' && used) { setFault(`${used} ${used === 1 ? 'person has' : 'people have'} this shift. Move them to another shift first.`); return; }
    if (!(await askConfirm(form.of === 'shift' ? `Delete the shift ${form.name}?` : 'Remove this person from the shift?', { action: form.of === 'shift' ? 'Delete' : 'Remove', danger: true }))) return; try { if (form.of === 'shift') { await deleteShift(form.id); await shifts.reload(); } else { await deleteEmployeeShift(form.id); await given.reload(); } notify('Removed'); setForm(null); } catch (e) { showError(e, 'It was not removed'); }
  };
  const canDelete = !!form?.id && (form.of === 'person' || roleIn(me.role, 'HR_MANAGER')); const active = new Set(given.rows.map((g) => g.employee_id)); const without = people.rows.filter((p) => p.status === 'Active' && !active.has(p.id));
  return (
    <div className={s.page}>
      <PageHeader group="People" title="Shifts" help="Working hours, and who works them." actions={<><Link href="/shifts/schedules" className={s.btn}>Shift calendar</Link>{may && <button type="button" className={`${s.btn} ${s.main}`} onClick={() => { setFault(''); setForm({ of: tab === 'people' ? 'person' : 'shift', ...blank }); }}><Plus size={16} aria-hidden /> {tab === 'people' ? 'Put someone on a shift' : 'New shift'}</button>}</>} />
      {error && <Note tone="bad">{error}</Note>}
      <Tabs label="Shifts" value={tab} onChange={setTab} items={[['people', 'People'], ['shifts', 'Shift times']]} />
      {tab === 'people' && !people.loading && !given.loading && without.length > 0 && <Note>{without.length} active {without.length === 1 ? 'employee has' : 'employees have'} no shift: {without.slice(0, 5).map((p) => p.name).join(', ')}{without.length > 5 ? ` and ${without.length - 5} more` : ''}.</Note>}
      {(tab === 'people' ? given : shifts).loading ? <p className={s.muted} role="status">Loading…</p> : tab === 'people' ? <DataTable label="People on shifts" rows={given.rows} onOpen={may ? (r) => { setFault(''); setForm({ of: 'person', ...blank, id: r.id, employee_id: r.employee_id, shift_id: r.shift_id, effective_from: r.effective_from }); } : undefined} empty={shifts.rows.length ? 'Nobody is on a shift yet.' : 'Add a shift under Shift times first.'} cols={[{ label: 'Employee', cell: (r) => r.employees?.name || 'Former employee' }, { label: 'Job title', cell: (r) => r.employees?.role || '–' }, { label: 'Shift', cell: (r) => r.shifts?.name || '–' }, { label: 'Hours', cell: (r) => (r.shifts ? `${r.shifts.start_time.slice(0, 5)} to ${r.shifts.end_time.slice(0, 5)}` : '–') }, { label: 'From', cell: (r) => showDate(r.effective_from) }]} />
        : <DataTable label="Shift times" rows={shifts.rows} onOpen={may ? (r) => { setFault(''); setForm({ of: 'shift', ...blank, id: r.id, name: r.name, start_time: r.start_time.slice(0, 5), end_time: r.end_time.slice(0, 5) }); } : undefined} empty="No shifts yet." cols={[{ label: 'Shift', cell: (r) => r.name }, { label: 'Starts', cell: (r) => r.start_time.slice(0, 5) }, { label: 'Ends', cell: (r) => r.end_time.slice(0, 5) }, { label: 'Length', right: true, cell: (r) => `${hours(r)} h` }, { label: 'People', right: true, cell: (r) => new Set(given.rows.filter((g) => g.shift_id === r.id).map((g) => g.employee_id)).size }]} />}
      {form && <Drawer title={form.of === 'shift' ? (form.id ? form.name : 'New shift') : form.id ? 'Change shift' : 'Put someone on a shift'} onClose={() => setForm(null)} footer={<>{canDelete && <button type="button" className={`${s.btn} ${s.danger}`} onClick={() => void remove()}>{form.of === 'shift' ? 'Delete' : 'Remove'}</button>}<button type="button" className={s.btn} onClick={() => setForm(null)}>Cancel</button><button type="button" className={`${s.btn} ${s.main}`} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button></>}>
        {fault && <Note tone="bad">{fault}</Note>}
        <div className={s.form}>{form.of === 'shift' ? <><Field label="Name" wide><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field><Field label="Starts"><input type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} /></Field><Field label="Ends" hint={form.end_time < form.start_time ? 'Ends the next day' : undefined}><input type="time" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} /></Field></>
          : <><Field label="Employee" wide><select value={form.employee_id} disabled={!!form.id} onChange={(e) => setForm({ ...form, employee_id: e.target.value })}><option value="">Choose an employee</option>{people.rows.filter((p) => p.status === 'Active' || p.id === form.employee_id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field><Field label="Shift"><select value={form.shift_id} onChange={(e) => setForm({ ...form, shift_id: e.target.value })}><option value="">Choose a shift</option>{shifts.rows.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field><Field label="First day" hint="Lasts until they get another shift"><input type="date" value={form.effective_from} onChange={(e) => setForm({ ...form, effective_from: e.target.value })} /></Field></>}</div></Drawer>}
    </div>
  );
}
