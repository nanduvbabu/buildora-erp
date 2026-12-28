'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { canUserApprove, getApprovalWorkflows, type ApprovalWorkflowStep } from '@/lib/services/approvalService';
import { deleteLeaveRequest, getLeaveRequests, updateLeaveStatus, type LeaveRequest } from '@/lib/services/leaveService';
import { supabase } from '@/lib/supabase/client';
import { exportToCSV } from '@/lib/utils/csvExport';
import { friendlyError, mustChange } from '@/lib/utils/errors';
import { roleIn } from '@/lib/utils/roles';
import { askConfirm, notify, showError } from '@/lib/ui/dialogs';
import { daysBetween, today } from '@/features/calc';
import { useOpenNew } from '@/lib/ui/useOpenNew';
import { LeaveForm } from '@/features/LeaveForm';
import type { Row } from '@/features/data';
import { DataTable, Drawer, Facts, Kpis, Note, showDate, useMe } from '@/features/ui';
import s from '@/features/features.module.css';

const days = (r: LeaveRequest) => daysBetween(r.start_date, r.end_date) + 1;

export default function LeavePage() {
  const me = useMe(); const hr = roleIn(me.role, 'HR_MANAGER'); const [rows, setRows] = useState<LeaveRequest[] | null>(null); const [steps, setSteps] = useState<ApprovalWorkflowStep[]>([]); const [error, setError] = useState(''); const [mine, setMine] = useState(false); const [open, setOpen] = useState<LeaveRequest | null>(null); const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false); useOpenNew(() => setAsking(true));
  const load = useCallback(async () => { try { const [r, w] = await Promise.all([getLeaveRequests(), getApprovalWorkflows('LEAVE')]); setRows(r); setSteps(w); setError(''); } catch (e) { setRows([]); setError(friendlyError(e)); } }, []); useEffect(() => { queueMicrotask(() => void load()); }, [load]);
  const all = rows || []; const own = (r: LeaveRequest) => !!me.employeeId && r.employee_id === me.employeeId; const may = (r: LeaveRequest) => r.status === 'Pending' && canUserApprove(me.user, steps[(r.current_approval_step || 1) - 1], { employee_id: r.employee_id, manager_id: r.employees?.manager_id });
  const now = today();
  const decide = async (r: LeaveRequest, next: 'Approved' | 'Rejected') => { if (busy || (next === 'Rejected' && !(await askConfirm(`Reject this leave?`, { action: 'Reject', danger: true, body: `${r.employees?.name}, ${showDate(r.start_date)} to ${showDate(r.end_date)}.` })))) return; setBusy(true); try { const got = await updateLeaveStatus(r.id!, next); notify(got.status === next ? `Leave ${next.toLowerCase()}` : 'Your approval is saved', 'good', got.status === next ? undefined : 'It now goes to the next approver.'); setOpen(null); window.dispatchEvent(new Event('buildora:changed')); await load(); } catch (e) { showError(e, 'The request was not changed'); } finally { setBusy(false); } };
  const cancel = async (r: LeaveRequest) => { if (!(await askConfirm('Cancel this leave?', { action: 'Cancel leave', danger: true, body: r.status === 'Approved' ? 'The days go back to the leave balance.' : undefined }))) return; try { await mustChange(supabase.from('leave_requests').update({ status: 'Cancelled' }).eq('id', r.id!).select('id')); notify('Leave cancelled'); setOpen(null); await load(); } catch (e) { showError(e, 'The leave was not cancelled'); } };
  const remove = async (r: LeaveRequest) => { if (!(await askConfirm('Delete this leave request?', { action: 'Delete', danger: true, body: 'It disappears from the records. Cancel it instead to keep the history.' }))) return; try { await deleteLeaveRequest(r.id!); notify('Request deleted'); setOpen(null); await load(); } catch (e) { showError(e, 'The request was not deleted'); } };
  return (
    <div className={s.page}>
      <PageHeader group="People" title="Leave" help="Ask for days off, and approve requests from your team." actions={<button type="button" className={`${s.btn} ${s.main}`} onClick={() => setAsking(true)}><Plus size={16} aria-hidden /> Ask for leave</button>} />
      {error && <Note tone="bad">{error}</Note>}
      {rows && !error && <Kpis items={[{ label: 'Waiting for you', value: all.filter(may).length }, { label: 'Waiting in total', value: all.filter((r) => r.status === 'Pending').length }, { label: 'On leave today', value: all.filter((r) => r.status === 'Approved' && r.start_date <= now && r.end_date >= now).length }, { label: 'Approved, still to come', value: all.filter((r) => r.status === 'Approved' && r.start_date > now).length }]} />}
      <DataTable label="Leave requests" loading={!rows} rows={(mine ? all.filter(may) : all) as unknown as Row[]} lead={<label className={s.check}><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Waiting for me</label>}
        tools={(shown) => <button type="button" className={s.btn} disabled={!shown.length} onClick={() => exportToCSV('leave', ['Employee', 'Department', 'Type', 'From', 'To', 'Days', 'Reason', 'Status'], shown.map((r) => [r.employees?.name || '', r.employees?.department || '', r.leave_type, r.start_date, r.end_date, days(r as LeaveRequest), r.reason || '', r.status || '']))}>Export CSV</button>} onOpen={(r) => setOpen(r as unknown as LeaveRequest)} empty={mine ? 'Nothing is waiting for you.' : 'No leave requests yet.'} cols={[{ label: 'Employee', cell: (r) => r.employees?.name || 'Former employee' }, { label: 'Type', cell: (r) => r.leave_type }, { label: 'From', cell: (r) => showDate(r.start_date) }, { label: 'To', cell: (r) => showDate(r.end_date) }, { label: 'Days', right: true, cell: (r) => days(r as LeaveRequest) }, { label: 'Status', cell: (r) => <><StatusBadge status={r.status} />{r.status === 'Pending' && steps.length > 1 && <small className={s.muted}> step {r.current_approval_step || 1} of {steps.length}</small>}</> }]} />
      {asking && <LeaveForm onClose={() => setAsking(false)} onDone={() => { setAsking(false); void load(); }} />}
      {open && <Drawer title={open.employees?.name || 'Leave request'} sub={<StatusBadge status={open.status || ''} />} onClose={() => setOpen(null)} footer={<>{hr && <button type="button" className={`${s.btn} ${s.danger}`} onClick={() => void remove(open)}>Delete</button>}{(own(open) || hr) && ['Pending', 'Approved'].includes(open.status || '') && <button type="button" className={s.btn} onClick={() => void cancel(open)}>Cancel leave</button>}{may(open) && <><button type="button" className={`${s.btn} ${s.danger}`} disabled={busy} onClick={() => void decide(open, 'Rejected')}>Reject</button><button type="button" className={`${s.btn} ${s.main}`} disabled={busy} onClick={() => void decide(open, 'Approved')}>Approve</button></>}</>}>
        {open.status === 'Pending' && !may(open) && <Note>{own(open) ? 'Your request is waiting for approval.' : 'Another person has to decide this request.'}</Note>}
        <Facts items={[['Type', open.leave_type], ['From', showDate(open.start_date)], ['To', showDate(open.end_date)], ['Days', days(open)], ['Department', open.employees?.department], ['Asked on', showDate(open.created_at)], ['Reason', open.reason]]} /></Drawer>}
    </div>
  );
}
