'use client';

import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { createUser, deleteUser, getUsers, updateUser, updateUserStatus, USER_ROLES, type AppUser } from '@/lib/services/userService';
import { friendlyError } from '@/lib/utils/errors';
import { normRole, roleLabel } from '@/lib/utils/roles';
import { askConfirm, askText, notify, showError } from '@/lib/ui/dialogs';
import { useRows, type Row } from '@/features/data';
import { DataTable, Drawer, Facts, Field, Kpis, Note, showTime, useMe } from '@/features/ui';
import s from '@/features/features.module.css';

const ABOUT: Record<string, string> = { SUPER_ADMIN: 'Everything, including other administrators', ADMIN: 'Everything except the Super Admin', MD: 'Reads everything and gives final approval', DIRECTOR: 'Reads everything and approves', PROJECT_MANAGER: 'Runs their own projects: tasks, orders, bills and approvals', QS: 'BOQ, measurement, bills and costs', PURCHASE_HEAD: 'Vendors and purchase orders', ACCOUNTS_HEAD: 'Bills, payments, expenses and salaries', HR_MANAGER: 'Employees, attendance, leave and payroll', ENGINEER: 'Site reports, tasks and attendance. No prices.', VIEWER: 'Reads only. No prices.' };
type Form = { id?: string; kind: 'existing' | 'new'; employee_id: string; name: string; title: string; phone: string; department: string; email: string; password: string; role: string };
const blank: Form = { kind: 'existing', employee_id: '', name: '', title: '', phone: '', department: '', email: '', password: '', role: 'VIEWER' };

export default function UsersPage() {
  const me = useMe(); const people = useRows({ table: 'employees', select: 'id, name, email, department, role, status', order: 'name', asc: true }), departments = useRows({ table: 'departments', order: 'name', asc: true }), perms = useRows({ table: 'role_permissions', select: 'role_name' });
  const [rows, setRows] = useState<AppUser[] | null>(null); const [error, setError] = useState(''); const [open, setOpen] = useState<AppUser | null>(null); const [form, setForm] = useState<Form | null>(null); const [fault, setFault] = useState(''); const [busy, setBusy] = useState(false);
  const load = async () => { try { setRows(await getUsers()); setError(''); } catch (e) { setRows([]); setError(friendlyError(e)); } }; useEffect(() => { queueMicrotask(() => void load()); }, []);
  if (!me.admin) return <div className={s.page}><PageHeader group="Administration" title="Users" /><Note>Only administrators can manage logins.</Note></div>;
  const all = rows || []; const nameOf = (u: AppUser) => u.employees?.name || u.email; const superMe = normRole(me.role) === 'SUPER_ADMIN'; const roles = [...new Set([...USER_ROLES, ...perms.rows.map((p) => normRole(p.role_name))])].filter((r) => r && (superMe || r !== 'SUPER_ADMIN')); const free = people.rows.filter((p) => p.status === 'Active' && !all.some((u) => u.employee_id === p.id));
  const mine = (u: AppUser) => u.auth_id === me.authId; const locked = (u: AppUser) => normRole(u.role) === 'SUPER_ADMIN' && !superMe;
  const save = async () => {
    if (!form || busy) return; const bad = form.kind === 'existing' && !form.id && !form.employee_id ? 'Choose the employee' : form.kind === 'new' && (!form.name.trim() || !form.title.trim()) ? 'Enter the name and job title' : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()) ? 'Enter the email they will sign in with' : !form.id && form.password.length < 8 ? 'The password needs at least 8 characters' : ''; setFault(bad); if (bad) return; setBusy(true);
    try {
      if (form.id) await updateUser(form.id, { role_name: form.role, department: form.department });
      else await createUser({ email: form.email.trim().toLowerCase(), password: form.password, role_name: form.role, department: form.department, status: 'Active', isNewEmployee: form.kind === 'new', employee_id: form.kind === 'new' ? undefined : form.employee_id, name: form.name.trim(), new_emp_job_title: form.title.trim(), new_emp_phone: form.phone.trim() });
      notify(form.id ? 'User updated' : 'Login created', 'good', form.id ? undefined : 'Give them the password in person and ask them to change it.'); setForm(null); setOpen(null); await load(); void people.reload();
    } catch (e) { setFault(friendlyError(e)); } finally { setBusy(false); }
  };
  const block = async (u: AppUser) => { const off = u.status !== 'Suspended'; if (!(await askConfirm(off ? `Block ${nameOf(u)}?` : `Allow ${nameOf(u)} to sign in again?`, { action: off ? 'Block' : 'Allow', danger: off, body: off ? 'They are signed out and cannot sign in until you allow them again.' : undefined }))) return; try { await updateUserStatus(u.id!, off ? 'Suspended' : 'Active'); notify(off ? 'User blocked' : 'User can sign in again'); setOpen(null); await load(); } catch (e) { showError(e, 'The user was not changed'); } };
  const reset = async (u: AppUser) => { const p = await askText(`New password for ${nameOf(u)}`, { label: 'New password', type: 'password', min: 8, hint: 'At least 8 characters. Ask them to change it after they sign in.', action: 'Set password' }); if (!p) return; try { await updateUser(u.id!, { password: p }); notify('Password changed'); } catch (e) { showError(e, 'The password was not changed'); } };
  const remove = async (u: AppUser) => { if (!(await askConfirm(`Delete the login of ${nameOf(u)}?`, { action: 'Delete login', danger: true, body: 'Their employee record stays. To stop access for a while, block them instead.' }))) return; try { await deleteUser(u.id!); notify('Login deleted'); setOpen(null); await load(); } catch (e) { showError(e, 'The login was not deleted'); } };
  return (
    <div className={s.page}>
      <PageHeader group="Administration" title="Users" help="Who can sign in, and what they may do." actions={<button type="button" className={`${s.btn} ${s.main}`} onClick={() => { setFault(''); setForm(blank); }}><Plus size={16} aria-hidden /> New user</button>} />
      {error && <Note tone="bad">{error}</Note>}
      {rows && !error && <Kpis items={[{ label: 'Can sign in', value: all.filter((u) => u.status !== 'Suspended').length }, { label: 'Blocked', value: all.filter((u) => u.status === 'Suspended').length }, { label: 'Administrators', value: all.filter((u) => ['ADMIN', 'SUPER_ADMIN'].includes(normRole(u.role))).length }, { label: 'Employees without a login', value: free.length }]} />}
      {!rows ? <p className={s.muted} role="status">Loading…</p> : <DataTable label="Users" rows={all as unknown as Row[]} onOpen={(r) => setOpen(r as unknown as AppUser)} empty="No users yet." cols={[{ label: 'Name', cell: (r) => nameOf(r as unknown as AppUser) }, { label: 'Email', cell: (r) => r.email }, { label: 'Role', cell: (r) => roleLabel(r.role) }, { label: 'Last signed in', cell: (r) => (r.last_login ? showTime(r.last_login) : 'Never') }, { label: 'Status', cell: (r) => <StatusBadge status={r.status === 'Suspended' ? 'Blocked' : 'Active'} variant={r.status === 'Suspended' ? 'danger' : 'success'} /> }]} />}
      {open && !form && <Drawer title={nameOf(open)} sub={open.email} onClose={() => setOpen(null)} footer={!locked(open) && <>{!mine(open) && <><button type="button" className={`${s.btn} ${s.danger}`} onClick={() => void remove(open)}>Delete</button><button type="button" className={s.btn} onClick={() => void block(open)}>{open.status === 'Suspended' ? 'Allow sign-in' : 'Block'}</button></>}<button type="button" className={s.btn} onClick={() => void reset(open)}>Set password</button><button type="button" className={`${s.btn} ${s.main}`} onClick={() => { setFault(''); setForm({ ...blank, id: open.id, email: open.email, role: normRole(open.role), department: open.department || open.employees?.department || '' }); }}>Change role</button></>}>
        {locked(open) && <Note>Only a Super Admin can change this user.</Note>}<Facts items={[['Role', roleLabel(open.role)], ['May do', ABOUT[normRole(open.role)] || 'Set under Roles & permissions'], ['Job title', open.employees?.role || 'Not linked to an employee'], ['Department', open.department || open.employees?.department], ['Last signed in', open.last_login ? showTime(open.last_login) : 'Never']]} /></Drawer>}
      {form && <Drawer title={form.id ? 'Change role' : 'New user'} sub={form.id ? form.email : undefined} onClose={() => setForm(null)} footer={<><button type="button" className={s.btn} onClick={() => setForm(null)}>Cancel</button><button type="button" className={`${s.btn} ${s.main}`} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : form.id ? 'Save changes' : 'Create login'}</button></>}>
        {fault && <Note tone="bad">{fault}</Note>}
        <div className={s.form}>
          {!form.id && <><Field label="Who is it for" wide><select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Form['kind'], employee_id: '' })}><option value="existing">An employee already in the list</option><option value="new">Someone new</option></select></Field>
            {form.kind === 'existing' ? <Field label="Employee" wide hint={free.length ? undefined : 'Every active employee already has a login'}><select value={form.employee_id} onChange={(e) => { const p = people.rows.find((x) => x.id === e.target.value); setForm({ ...form, employee_id: e.target.value, email: p?.email || form.email, department: p?.department || form.department }); }}><option value="">Choose an employee</option>{free.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
              : <><Field label="Full name"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field><Field label="Job title"><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field><Field label="Phone"><input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field></>}
            <Field label="Email to sign in with"><input type="email" autoComplete="off" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field><Field label="First password" hint="At least 8 characters"><input type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field></>}
          <Field label="Role" hint={ABOUT[form.role] || 'Set under Roles & permissions'} wide><select value={form.role} disabled={!!form.id && form.email === me.user?.email} onChange={(e) => setForm({ ...form, role: e.target.value })}>{roles.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}</select></Field>
          <Field label="Department"><select value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })}><option value="">Not set</option>{[...new Set([...departments.rows.map((d) => d.name as string), ...(form.department ? [form.department] : [])])].map((d) => <option key={d}>{d}</option>)}</select></Field>
        </div></Drawer>}
    </div>
  );
}
