'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Kanban, List, Plus } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { createTask, deleteTask, getAllTasks, TASK_PRIORITIES, TASK_STATUSES, updateTask, updateTaskStatus, type Task } from '@/lib/services/taskService';
import { friendlyError } from '@/lib/utils/errors';
import { todayLocal } from '@/lib/utils/dates';
import { askConfirm, notify, showError } from '@/lib/ui/dialogs';
import { useRows, type Row } from './data';
import { usePerm } from './perm';
import { DataTable, Drawer, Field, Kpis, Note, showDate, useMe } from './ui';
import { useOpenNew } from '@/lib/ui/useOpenNew';
import s from './features.module.css';

const blank = { title: '', description: '', project_id: '', assigned_to: '', priority: 'Medium', status: 'To Do', due_date: '' };
type Form = typeof blank & { id?: string };
const late = (t: Task) => !!t.due_date && t.status !== 'Completed' && t.due_date < todayLocal();

/** The same tasks as a list or as a board. */
export function TaskPage({ board }: { board: boolean }) {
  const me = useMe(); const perm = usePerm('Operations'); const canEdit = me.write && perm.edit;
  const projects = useRows({ table: 'projects', select: 'id, name', order: 'name', asc: true }); const people = useRows({ table: 'employees', select: 'id, name, status', order: 'name', asc: true });
  const [tasks, setTasks] = useState<Task[] | null>(null); const [error, setError] = useState(''); const [find, setFind] = useState(''); const [project, setProject] = useState(''); const [who, setWho] = useState(''); const [lateOnly, setLateOnly] = useState(false);
  const [form, setForm] = useState<Form | null>(null); const [busy, setBusy] = useState(false); const [drag, setDrag] = useState(''); const [over, setOver] = useState('');
  const load = async () => { try { setTasks(await getAllTasks()); setError(''); } catch (e) { setTasks([]); setError(friendlyError(e)); } }; useEffect(() => { queueMicrotask(() => void load()); }, []);
  const shown = useMemo(() => (tasks || []).filter((t) => (!project || t.project_id === project) && (!who || (who === 'me' ? t.assigned_to === me.employeeId : who === 'none' ? !t.assigned_to : t.assigned_to === who)) && (!lateOnly || late(t)) && `${t.title} ${t.description || ''}`.toLowerCase().includes(find.trim().toLowerCase())), [tasks, project, who, lateOnly, find, me.employeeId]);
  const all = tasks || [];
  const open = (t?: Task) => setForm(t ? { id: t.id, title: t.title, description: t.description || '', project_id: t.project_id || '', assigned_to: t.assigned_to || '', priority: t.priority || 'Medium', status: t.status || 'To Do', due_date: t.due_date || '' } : { ...blank, project_id: project });
  useOpenNew(() => open(), me.write && !!perm.create);
  const save = async () => {
    if (!form || busy) return; if (!form.title.trim()) return notify('Give the task a title', 'bad'); if (!form.project_id) return notify('Choose the project', 'bad'); setBusy(true);
    const { id, ...f } = form; const body = { ...f, title: f.title.trim(), description: f.description.trim() || undefined, assigned_to: f.assigned_to || null, due_date: f.due_date || null };
    try { if (id) await updateTask(id, body); else await createTask(body); notify(id ? 'Task updated' : 'Task added'); setForm(null); await load(); } catch (e) { showError(e, 'The task was not saved'); } finally { setBusy(false); }
  };
  const move = async (t: Task, next: string) => { if (t.status === next) return; setTasks((x) => (x || []).map((y) => (y.id === t.id ? { ...y, status: next } : y))); try { await updateTaskStatus(t.id!, next); } catch (e) { showError(e, 'The task was not moved'); await load(); } };
  const remove = async () => { if (!form?.id || !(await askConfirm(`Delete “${form.title}”?`, { action: 'Delete', danger: true, body: 'This cannot be undone.' }))) return; try { await deleteTask(form.id); setForm(null); notify('Task deleted'); await load(); } catch (e) { showError(e, 'The task was not deleted'); } };

  return (
    <div className={s.page}>
      <PageHeader group="Projects" title={board ? 'Task board' : 'Tasks'} help="Who does what, by when." actions={<>
        <Link className={s.btn} href={board ? '/tasks' : '/tasks/board'}>{board ? <List size={16} aria-hidden /> : <Kanban size={16} aria-hidden />} {board ? 'Show as list' : 'Show as board'}</Link>
        {me.write && perm.create && <button type="button" className={`${s.btn} ${s.main}`} onClick={() => open()}><Plus size={16} aria-hidden /> New task</button>}</>} />
      {error && <Note tone="bad">{error}</Note>}
      {!board && tasks && <Kpis items={[{ label: 'Open tasks', value: all.filter((t) => t.status !== 'Completed').length }, { label: 'Late', value: all.filter(late).length, tone: 'negative' }, { label: 'Blocked', value: all.filter((t) => t.status === 'Blocked').length, tone: 'negative' }, { label: 'Completed', value: all.filter((t) => t.status === 'Completed').length }]} />}
      {board && <div className={s.group}>
        <input className={`${s.input} ${s.auto}`} type="search" aria-label="Search tasks" placeholder="Search tasks" value={find} onChange={(e) => setFind(e.target.value)} />
        <select className={`${s.input} ${s.auto}`} aria-label="Project" value={project} onChange={(e) => setProject(e.target.value)}><option value="">All projects</option>{projects.rows.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <select className={`${s.input} ${s.auto}`} aria-label="Assigned to" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Everyone</option>{me.employeeId && <option value="me">My tasks</option>}<option value="none">Not assigned</option>{people.rows.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      </div>}
      {!tasks ? <p className={s.muted} role="status">Loading…</p> : !board ? (
        <DataTable label="Tasks" rows={shown as unknown as Row[]} lead={<>{me.employeeId && <label className={s.check}><input type="checkbox" checked={who === 'me'} onChange={(e) => setWho(e.target.checked ? 'me' : '')} /> My tasks</label>}<label className={s.check}><input type="checkbox" checked={lateOnly} onChange={(e) => setLateOnly(e.target.checked)} /> Late</label></>} onOpen={(r) => open(r as unknown as Task)} empty={all.length ? 'No task matches this choice.' : 'No tasks yet.'} cols={[{ label: 'Task', cell: (r) => r.title }, { label: 'Project', cell: (r) => r.projects?.name || (r.project_id ? 'Another project' : 'No project') }, { label: 'Assigned to', cell: (r) => r.employees?.name || 'Not assigned' }, { label: 'Priority', cell: (r) => <StatusBadge status={r.priority} /> }, { label: 'Due', cell: (r) => <>{showDate(r.due_date)}{late(r as unknown as Task) && <> <StatusBadge status="Late" variant="danger" /></>}</> }, { label: 'Status', cell: (r) => <StatusBadge status={r.status} /> }]} />
      ) : (
        <div className={s.board}>{TASK_STATUSES.map((col) => { const cards = shown.filter((t) => t.status === col); return (
          <section key={col} className={`${s.lane} ${over === col ? s.laneOver : ''}`} aria-label={`${col}, ${cards.length} tasks`} onDragOver={(e) => { if (!canEdit) return; e.preventDefault(); setOver(col); }} onDragLeave={() => setOver((o) => (o === col ? '' : o))} onDrop={(e) => { e.preventDefault(); setOver(''); const t = all.find((x) => x.id === drag); if (t) void move(t, col); }}>
            <h2 className={s.laneHead}>{col}<span>{cards.length}</span></h2>
            {cards.map((t) => <article key={t.id} className={s.card} draggable={canEdit} onDragStart={(e) => { setDrag(t.id!); e.dataTransfer.effectAllowed = 'move'; }}>
              <button type="button" className={s.rowBtn} onClick={() => open(t)}>{t.title}</button>
              <p className={s.muted}>{t.projects?.name || (t.project_id ? 'Another project' : 'No project')}</p>
              <div className={s.group}><StatusBadge status={t.priority} />{t.due_date && <StatusBadge status={showDate(t.due_date)} variant={late(t) ? 'danger' : 'neutral'} />}</div>
              <div className={s.cardFoot}><span className={s.muted}>{t.employees?.name || 'Not assigned'}</span>{canEdit && <select aria-label={`Move “${t.title}” to`} className={`${s.input} ${s.small}`} value={t.status} onChange={(e) => void move(t, e.target.value)}>{TASK_STATUSES.map((x) => <option key={x}>{x}</option>)}</select>}</div>
            </article>)}
            {!cards.length && <p className={s.laneEmpty}>Nothing here</p>}
          </section>); })}</div>
      )}
      {form && (
        <Drawer title={form.id ? 'Task' : 'New task'} onClose={() => setForm(null)} footer={<>{form.id && me.write && perm.remove && <button type="button" className={`${s.btn} ${s.danger}`} onClick={() => void remove()}>Delete</button>}<button type="button" className={s.btn} onClick={() => setForm(null)}>Close</button>{(form.id ? canEdit : perm.create && me.write) && <button type="button" className={`${s.btn} ${s.main}`} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save task'}</button>}</>}>
          <div className={s.form}>
            <Field label="Task" wide><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
            <Field label="Project"><select value={form.project_id} onChange={(e) => setForm({ ...form, project_id: e.target.value })}><option value="">Choose a project</option>{projects.rows.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
            <Field label="Assigned to"><select value={form.assigned_to} onChange={(e) => setForm({ ...form, assigned_to: e.target.value })}><option value="">Not assigned</option>{people.rows.filter((p) => p.status === 'Active' || p.id === form.assigned_to).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
            <Field label="Priority"><select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>{TASK_PRIORITIES.map((x) => <option key={x}>{x}</option>)}</select></Field>
            <Field label="Status"><select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>{TASK_STATUSES.map((x) => <option key={x}>{x}</option>)}</select></Field>
            <Field label="Due date"><input type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} /></Field>
            <Field label="Details" wide><textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          </div>
        </Drawer>
      )}
    </div>
  );
}
