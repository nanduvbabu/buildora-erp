'use client';

import { useId, useMemo, useState } from 'react';
import { createLeaveRequest } from '@/lib/services/leaveService';
import { friendlyError } from '@/lib/utils/errors';
import { roleIn } from '@/lib/utils/roles';
import { notify } from '@/lib/ui/dialogs';
import { daysBetween, n, today } from './calc';
import { useRows } from './data';
import { Drawer, Facts, Field, Note, useMe } from './ui';
import s from './features.module.css';

const TYPES = ['Annual Leave', 'Sick Leave', 'Casual Leave', 'Maternity Leave', 'Paternity Leave', 'Emergency Leave', 'Unpaid Leave'];

/** Ask for leave, in a pop-up. HR can ask for somebody else. */
export function LeaveForm({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const id = useId(); const me = useMe(); const hr = roleIn(me.role, 'HR_MANAGER'); const [v, setV] = useState({ who: '', type: 'Annual Leave', from: '', to: '', reason: '' }); const who = v.who || me.employeeId || ''; const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const people = useRows({ table: 'employees', select: 'id, name, status', order: 'name', asc: true, skip: !hr }), balances = useRows({ table: 'leave_balances', eq: { employee_id: who, year: (v.from || today()).slice(0, 4) }, skip: !who }), others = useRows({ table: 'leave_requests', select: 'id, start_date, end_date, status', eq: { employee_id: who }, skip: !who });
  const b = balances.rows[0]; const key = /annual/i.test(v.type) ? 'annual' : /sick/i.test(v.type) ? 'sick' : /casual/i.test(v.type) ? 'casual' : ''; const left = b && key ? n(b[`${key}_total`]) - n(b[`${key}_used`]) : null; const count = v.from && v.to ? daysBetween(v.from, v.to) + 1 : 0;
  const clash = useMemo(() => !!v.from && !!v.to && others.rows.some((r) => ['Pending', 'Approved'].includes(r.status) && r.start_date <= v.to && r.end_date >= v.from), [others.rows, v.from, v.to]);
  const send = async () => {
    const bad = !who ? 'Choose the employee' : !v.from || !v.to ? 'Choose the first and last day' : count < 1 ? 'The last day is before the first day' : clash ? 'There is already a request for some of these days' : ''; setError(bad); if (bad || busy) return; setBusy(true);
    try { await createLeaveRequest({ employee_id: who, leave_type: v.type, start_date: v.from, end_date: v.to, reason: v.reason.trim() || undefined }); notify('Request sent', 'good', `${count} ${count === 1 ? 'day' : 'days'} of ${v.type.toLowerCase()}`); onDone(); } catch (e) { setError(friendlyError(e)); setBusy(false); }
  };
  return (
    <Drawer title="Ask for leave" onClose={onClose} footer={<><button type="button" className={s.btn} onClick={onClose}>Cancel</button><button type="submit" form={id} className={`${s.btn} ${s.main}`} disabled={busy}>{busy ? 'Sending…' : 'Send request'}</button></>}>
      {!me.employeeId && !hr && <Note tone="warn">Your login is not linked to an employee record. Ask an administrator to link it.</Note>}
      {error && <Note tone="bad">{error}</Note>}
      {b && <Facts items={([['Annual', 'annual'], ['Sick', 'sick'], ['Casual', 'casual']] as const).map(([l, k]) => [`${l} leave left`, `${n(b[`${k}_total`]) - n(b[`${k}_used`])} of ${n(b[`${k}_total`])} days`])} />}
      <form id={id} className={s.stackList} onSubmit={(e) => { e.preventDefault(); void send(); }} noValidate>
        <div className={s.form}>
          {hr && <Field label="Employee" wide><select value={who} onChange={(e) => setV({ ...v, who: e.target.value })}><option value="">Choose an employee</option>{people.rows.filter((p) => p.status === 'Active').map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === me.employeeId ? ' (me)' : ''}</option>)}</select></Field>}
          <Field label="Type of leave" wide><select value={v.type} onChange={(e) => setV({ ...v, type: e.target.value })}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
          <Field label="First day"><input type="date" value={v.from} onChange={(e) => setV({ ...v, from: e.target.value, to: !v.to || v.to < e.target.value ? e.target.value : v.to })} /></Field>
          <Field label="Last day"><input type="date" min={v.from || undefined} value={v.to} onChange={(e) => setV({ ...v, to: e.target.value })} /></Field>
          <Field label="Reason" wide><textarea value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} /></Field>
        </div>
        {count > 0 && <Note tone={left !== null && count > left ? 'warn' : 'info'}>{count} {count === 1 ? 'day' : 'days'}{left === null ? '.' : count > left ? `, but only ${left} left. The extra days may be unpaid.` : `. ${left - count} left after this.`}</Note>}
      </form>
    </Drawer>
  );
}
