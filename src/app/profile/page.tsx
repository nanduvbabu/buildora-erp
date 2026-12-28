'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Camera, KeyRound, Pencil } from 'lucide-react';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { useAuth } from '@/lib/context/AuthContext';
import { getEmployeeById, type Employee } from '@/lib/services/employeeService';
import { supabase } from '@/lib/supabase/client';
import { mustChange } from '@/lib/utils/errors';
import { roleLabel } from '@/lib/utils/roles';
import { notify, showError } from '@/lib/ui/dialogs';
import { n, today } from '@/features/calc';
import { useRows } from '@/features/data';
import { PersonTop } from '@/features/PersonTop';
import { ThemePicker } from '@/features/ThemePicker';
import { Drawer, Facts, Field, Kpis, Note, showDate } from '@/features/ui';
import s from '@/features/features.module.css';

export default function ProfilePage() {
  const { user, refreshUser } = useAuth(); const p = user?.employees; const id = user?.employee_id; const now = today();
  const [edit, setEdit] = useState<'details' | 'password' | null>(null); const [phone, setPhone] = useState(''); const [pass, setPass] = useState({ old: '', next: '', again: '' }); const [busy, setBusy] = useState(''); const [fault, setFault] = useState(''); const [full, setFull] = useState<Employee | null>(null);
  const load = useCallback(async () => { if (id) try { setFull(await getEmployeeById(id)); } catch { /* the basics below still show */ } }, [id]); useEffect(() => { queueMicrotask(() => void load()); }, [load]);
  const eq = { employee_id: id || undefined }; const marks = useRows({ table: 'attendance', select: 'id, date, status', eq, order: 'date', limit: 40, skip: !id }), balance = useRows({ table: 'leave_balances', eq: { ...eq, year: now.slice(0, 4) }, skip: !id }), leave = useRows({ table: 'leave_requests', eq, order: 'start_date', limit: 5, skip: !id }), tasks = useRows({ table: 'tasks', select: 'id, title, status, due_date, project_id, projects(name)', eq: { assigned_to: id || undefined }, order: 'due_date', asc: true, skip: !id }), boss = useRows({ table: 'employees', select: 'id, name', eq: { id: full?.manager_id || undefined }, skip: !full?.manager_id });
  const name = p?.name || user?.email || 'You'; const photo = p?.avatar_url || (user as { avatar_url?: string } | null)?.avatar_url;
  const open = tasks.rows.filter((t) => t.status !== 'Completed'); const late = open.filter((t) => t.due_date && t.due_date < now).length; const month = marks.rows.filter((r) => String(r.date).startsWith(now.slice(0, 7))); const present = month.filter((r) => ['Present', 'Work From Home', 'On Duty'].includes(r.status)).length + month.filter((r) => r.status === 'Half Day').length / 2; const b = balance.rows[0]; const left = b ? ['annual', 'sick', 'casual'].reduce((a, k) => a + n(b[`${k}_total`]) - n(b[`${k}_used`]), 0) : null;
  const start = (what: 'details' | 'password') => { setFault(''); setPhone(p?.phone || ''); setPass({ old: '', next: '', again: '' }); setEdit(what); };
  const savePhone = async () => { if (phone && !/^[+\d][\d\s()-]{6,18}$/.test(phone.trim())) return setFault('The phone number does not look right'); setBusy('phone'); try { await mustChange(supabase.from('employees').update({ phone: phone.trim() || null }).eq('id', id!).select('id')); await refreshUser?.(); await load(); setEdit(null); notify('Profile saved'); } catch (e) { showError(e, 'Your profile was not saved'); } finally { setBusy(''); } };
  const savePhoto = async (f?: File) => {
    if (!f || !id) return; if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return notify('Use a JPG, PNG or WebP picture', 'bad'); if (f.size > 3e6) return notify('The picture is larger than 3 MB', 'bad'); setBusy('photo');
    try { const path = `${crypto.randomUUID()}.${f.type.split('/')[1].replace('jpeg', 'jpg')}`; const up = await supabase.storage.from('avatars').upload(path, f); if (up.error) throw up.error; const url = supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl; await mustChange(supabase.from('employees').update({ avatar_url: url }).eq('id', id).select('id')); await refreshUser?.(); notify('Photo changed'); } catch (e) { showError(e, 'The photo was not changed'); } finally { setBusy(''); }
  };
  const savePass = async () => {
    const bad = !pass.old ? 'Enter your current password' : pass.next.length < 8 ? 'The new password needs at least 8 characters' : pass.next !== pass.again ? 'The two new passwords are different' : pass.next === pass.old ? 'Choose a password you are not using now' : ''; setFault(bad); if (bad) return; setBusy('pass');
    try { const check = await supabase.auth.signInWithPassword({ email: user!.email, password: pass.old }); if (check.error) { setFault('Your current password is not right.'); return; } const { error } = await supabase.auth.updateUser({ password: pass.next }); if (error) throw error; setEdit(null); notify('Password changed'); } catch (e) { showError(e, 'The password was not changed'); } finally { setBusy(''); }
  };
  return (
    <div className={s.page}>
      <PersonTop name={name} sub={[p?.role, p?.department].filter(Boolean).join(', ') || user?.email} badge={roleLabel(user?.role)} tone="info" photo={photo}
        camera={id && <><Camera size={16} aria-hidden /><span className={s.sr}>{busy === 'photo' ? 'Uploading…' : 'Change photo'}</span><input type="file" accept="image/jpeg,image/png,image/webp" disabled={!!busy} onChange={(e) => { void savePhoto(e.target.files?.[0]); e.target.value = ''; }} /></>}
        actions={<><button type="button" className={s.btn} onClick={() => start('password')}><KeyRound size={16} aria-hidden /> Change password</button>{id && <button type="button" className={`${s.btn} ${s.main}`} onClick={() => start('details')}><Pencil size={16} aria-hidden /> Edit profile</button>}</>} />
      {!id && <Note tone="warn">Your login is not linked to an employee record. Ask an administrator to link it.</Note>}
      {id && <Kpis items={[{ label: 'Days present this month', value: present, meta: `${month.length} ${month.length === 1 ? 'day' : 'days'} marked` }, { label: 'Leave days left', value: left ?? 'Not set', meta: b ? 'Annual, sick and casual' : 'Ask HR to set your balance' }, { label: 'My open tasks', value: open.length, meta: late ? `${late} late` : 'Nothing is late', tone: late ? 'negative' : 'positive' }, { label: 'Leave requests waiting', value: leave.rows.filter((r) => r.status === 'Pending').length }]} />}
      <div className={s.two}>
        <section className={s.panel}><h2 className={s.h3}>Contact and work</h2>
          <Facts items={[['Email', user?.email], ['Phone', p?.phone || 'Not set'], ['Employee number', full?.employee_id || 'Not set'], ['Joined', full?.joining_date ? showDate(full.joining_date) : 'Not set'], ['Works at', full?.project || 'Head office'], ['Reports to', full?.manager_id ? boss.rows[0]?.name || 'Not visible to you' : 'Nobody']]} />
          <p className={`${s.muted} ${s.small}`}>Ask HR to change your name, job title or department.</p></section>
        <section className={s.panel}><h2 className={s.h3}>How Buildora looks</h2>
          <ThemePicker />
          <p className={`${s.muted} ${s.small}`}>Your choice stays on this device.</p></section>
      </div>
      {id && <div className={s.two}>
        <section className={s.panel}><div className={s.split}><h2 className={s.h3}>My tasks</h2><Link href="/tasks" className={s.link}>All tasks</Link></div>
          {open.length ? <ul className={s.todo}>{open.slice(0, 5).map((t) => <li key={t.id}><Link href="/tasks">{t.title}<br /><small>{t.projects?.name || (t.project_id ? 'Another project' : 'No project')}</small></Link><StatusBadge status={t.due_date && t.due_date < now ? `Due ${showDate(t.due_date)}` : t.status} variant={t.due_date && t.due_date < now ? 'danger' : undefined} /></li>)}</ul> : <p className={s.muted}>You have no open tasks.</p>}</section>
        <section className={s.panel}><div className={s.split}><h2 className={s.h3}>My leave</h2><Link href="/leave?new=1" className={s.link}>Ask for leave</Link></div>
          {leave.rows.length ? <ul className={s.todo}>{leave.rows.map((r) => <li key={r.id}><Link href="/leave">{r.leave_type}<br /><small>{showDate(r.start_date)} to {showDate(r.end_date)}</small></Link><StatusBadge status={r.status} /></li>)}</ul> : <p className={s.muted}>You have not asked for leave yet.</p>}</section>
      </div>}
      {edit === 'details' && <Drawer title="Edit profile" onClose={() => setEdit(null)} footer={<><button type="button" className={s.btn} onClick={() => setEdit(null)}>Cancel</button><button type="button" className={`${s.btn} ${s.main}`} disabled={!!busy} onClick={() => void savePhone()}>{busy === 'phone' ? 'Saving…' : 'Save changes'}</button></>}>
        {fault && <Note tone="bad">{fault}</Note>}
        <Field label="Phone" hint="Include the country code, such as +91"><input type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        <Facts items={[['Name', name], ['Job title', p?.role || 'Not set'], ['Department', p?.department || 'Not set'], ['Email', user?.email]]} /><p className={`${s.muted} ${s.small}`}>Only HR can change these.</p></Drawer>}
      {edit === 'password' && <Drawer title="Change password" onClose={() => setEdit(null)} footer={<><button type="button" className={s.btn} onClick={() => setEdit(null)}>Cancel</button><button type="submit" form="password" className={`${s.btn} ${s.main}`} disabled={!!busy}>{busy === 'pass' ? 'Saving…' : 'Save password'}</button></>}>
        {fault && <Note tone="bad">{fault}</Note>}
        <form id="password" className={s.stackList} onSubmit={(e) => { e.preventDefault(); void savePass(); }} noValidate><input type="text" name="username" autoComplete="username" value={user?.email || ''} readOnly hidden />
          <Field label="Current password"><input type="password" autoComplete="current-password" value={pass.old} onChange={(e) => setPass({ ...pass, old: e.target.value })} /></Field>
          <Field label="New password" hint="At least 8 characters"><input type="password" autoComplete="new-password" value={pass.next} onChange={(e) => setPass({ ...pass, next: e.target.value })} /></Field>
          <Field label="New password again"><input type="password" autoComplete="new-password" value={pass.again} onChange={(e) => setPass({ ...pass, again: e.target.value })} /></Field></form></Drawer>}
    </div>
  );
}
