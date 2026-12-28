'use client';
import { useState } from 'react';
import { createEmployee, saveSalary, updateEmployee, type Employee } from '@/lib/services/employeeService';
import { friendlyError } from '@/lib/utils/errors';
import { roleIn } from '@/lib/utils/roles';
import { todayLocal } from '@/lib/utils/dates';
import { notify } from '@/lib/ui/dialogs';
import { useRows } from './data';
import { n } from './calc';
import { Drawer, Field, Note, useMe } from './ui';
import s from './features.module.css';

/** Add or change one employee, in a pop-up. */
export function EmployeeForm({ person, onClose, onDone }: { person?: Employee; onClose: () => void; onDone: () => void }) {
  const me = useMe(); const pay = roleIn(me.role, 'HR_MANAGER');
  const departments = useRows({ table: 'departments', order: 'name', asc: true }), titles = useRows({ table: 'job_roles', order: 'name', asc: true }), projects = useRows({ table: 'projects', select: 'id, name', order: 'name', asc: true }), people = useRows({ table: 'employees', select: 'id, name, status', order: 'name', asc: true });
  const [v, setV] = useState({ name: person?.name || '', employee_id: person?.employee_id || '', email: person?.email || '', phone: person?.phone || '', role: person?.role || '', department: person?.department || '', project: person?.project || '', manager_id: person?.manager_id || '', joining_date: person?.joining_date || (person ? '' : todayLocal()), status: person?.status || 'Active', salary: person?.salary ? String(person.salary) : '' });
  const [errs, setErrs] = useState<string[]>([]); const [busy, setBusy] = useState(false); const put = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const dept = departments.rows.find((d) => d.name === v.department); const jobs = [...new Set([...titles.rows.filter((t) => !dept || !t.department_id || t.department_id === dept.id).map((t) => t.name as string), ...(v.role ? [v.role] : [])])];
  const save = async () => {
    const bad = [!v.name.trim() && 'Enter the full name', !v.role.trim() && 'Choose the job title', v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim()) && 'The email does not look right', v.phone && !/^[+\d][\d\s()-]{6,18}$/.test(v.phone.trim()) && 'The phone number does not look right', n(v.salary) < 0 && 'The salary cannot be negative'].filter(Boolean) as string[]; setErrs(bad); if (bad.length || busy) return; setBusy(true);
    const { salary, ...f } = v; const body = { ...f, name: f.name.trim(), employee_id: f.employee_id.trim() || null, email: f.email.trim().toLowerCase() || null, phone: f.phone.trim() || null, department: f.department || null, project: f.project || null, manager_id: f.manager_id || null, joining_date: f.joining_date || null } as unknown as Partial<Employee>;
    try {
      let id = person?.id; if (id) await updateEmployee(id, body); else id = (await createEmployee(body)).id;
      if (pay && id && n(salary) !== n(person?.salary)) try { await saveSalary(id, n(salary)); } catch (e) { notify(`${body.name} is saved, but not the salary`, 'bad', friendlyError(e)); onDone(); return; }
      notify(person ? 'Employee updated' : `${body.name} added`); onDone();
    } catch (e) { const m = friendlyError(e); setErrs([/already/i.test(m) ? 'Another employee already has this email or employee number.' : m]); setBusy(false); }
  };
  const actions = <><button type="button" className={s.btn} onClick={onClose}>Cancel</button><button type="button" className={`${s.btn} ${s.main}`} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : person ? 'Save changes' : 'Add employee'}</button></>;
  const body = <>
    {errs.length > 0 && <Note tone="bad">{errs.length === 1 ? errs[0] : <ul>{errs.map((e) => <li key={e}>{e}</li>)}</ul>}</Note>}
    <div className={s.form}>
      <Field label="Full name" wide><input value={v.name} onChange={put('name')} autoComplete="off" /></Field>
      <Field label="Department"><select value={v.department} onChange={put('department')}><option value="">Not set</option>{[...new Set([...departments.rows.map((d) => d.name as string), ...(v.department ? [v.department] : [])])].map((d) => <option key={d}>{d}</option>)}</select></Field>
      <Field label="Job title" hint={titles.loading || jobs.length ? undefined : 'Add job titles under Administration, Departments & titles'}><select value={v.role} onChange={put('role')}><option value="">Choose a job title</option>{jobs.map((t) => <option key={t}>{t}</option>)}</select></Field>
      <Field label="Phone"><input type="tel" value={v.phone} onChange={put('phone')} /></Field>
      <Field label="Email"><input type="email" value={v.email} onChange={put('email')} /></Field>
      <Field label="Employee number"><input value={v.employee_id} onChange={put('employee_id')} placeholder="EMP-005" /></Field>
      <Field label="Joined on"><input type="date" value={v.joining_date} onChange={put('joining_date')} /></Field>
      <Field label="Reports to" hint="This person can approve their leave"><select value={v.manager_id} onChange={put('manager_id')}><option value="">Nobody</option>{people.rows.filter((p) => p.id !== person?.id && (p.status === 'Active' || p.id === v.manager_id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
      <Field label="Works at"><select value={v.project} onChange={put('project')}><option value="">Head office</option>{[...new Set([...projects.rows.map((p) => p.name as string), ...(v.project ? [v.project] : [])])].map((p) => <option key={p}>{p}</option>)}</select></Field>
      <Field label="Status"><select value={v.status} onChange={put('status')}>{['Active', 'On Leave', 'Inactive'].map((x) => <option key={x}>{x}</option>)}</select></Field>
      {pay && <Field label="Monthly salary (₹)" hint="Only HR, accounts and directors can see it"><input type="number" min="0" step="1" inputMode="decimal" value={v.salary} onChange={put('salary')} /></Field>}
    </div></>;
  return <Drawer title={person ? 'Edit employee' : 'New employee'} onClose={onClose} footer={actions}>{body}</Drawer>;
}
