'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { getEmployees, type Employee } from '@/lib/services/employeeService';
import { exportToCSV } from '@/lib/utils/csvExport';
import { friendlyError } from '@/lib/utils/errors';
import { roleIn } from '@/lib/utils/roles';
import { useOpenNew } from '@/lib/ui/useOpenNew';
import type { Row } from '@/features/data';
import { EmployeeForm } from '@/features/EmployeeForm';
import { usePerm } from '@/features/perm';
import { DataTable, Kpis, Note, useMe } from '@/features/ui';
import s from '@/features/features.module.css';

export default function EmployeesPage() {
  const me = useMe(); const router = useRouter(); const perm = usePerm('Core HR'); const canAdd = roleIn(me.role, 'HR_MANAGER') && perm.create;
  const [rows, setRows] = useState<Employee[] | null>(null); const [error, setError] = useState(''); const [adding, setAdding] = useState(false);
  useOpenNew(() => setAdding(true), canAdd);
  const load = async () => { try { setRows(await getEmployees()); setError(''); } catch (e) { setRows([]); setError(friendlyError(e)); } }; useEffect(() => { queueMicrotask(() => void load()); }, []);
  const all = useMemo(() => [...(rows || [])].sort((a, b) => a.name.localeCompare(b.name)), [rows]); const depts = [...new Set(all.map((e) => e.department).filter(Boolean))] as string[];
  return (
    <div className={s.page}>
      <PageHeader group="People" title="Employees" help="Everyone who works for the company." actions={canAdd && <button type="button" className={`${s.btn} ${s.main}`} onClick={() => setAdding(true)}><Plus size={16} aria-hidden /> New employee</button>} />
      {error && <Note tone="bad">{error} <button type="button" className={s.link} onClick={() => void load()}>Try again</button></Note>}
      {rows && !error && <Kpis items={[{ label: 'Active', value: all.filter((e) => e.status === 'Active').length }, { label: 'On leave', value: all.filter((e) => e.status === 'On Leave').length }, { label: 'Departments', value: depts.length }, { label: 'Left or inactive', value: all.filter((e) => e.status === 'Inactive').length }]} />}
      <DataTable label="Employees" loading={!rows} rows={all as unknown as Row[]}
        tools={(shown) => <button type="button" className={s.btn} disabled={!shown.length} onClick={() => exportToCSV('employees', ['Number', 'Name', 'Job title', 'Department', 'Works at', 'Phone', 'Email', 'Joined', 'Status'], shown.map((e) => [e.employee_id || '', e.name, e.role, e.department || '', e.project || 'Head office', e.phone || '', e.email || '', e.joining_date || '', e.status]))}>Export CSV</button>} onOpen={(r) => router.push(`/employees/${r.id}`)} empty="No employees yet." cols={[{ label: 'Name', cell: (r) => r.name }, { label: 'Number', cell: (r) => r.employee_id || '–' }, { label: 'Job title', cell: (r) => r.role || '–' }, { label: 'Department', cell: (r) => r.department || '–' }, { label: 'Works at', cell: (r) => r.project || 'Head office' }, { label: 'Phone', cell: (r) => r.phone || '–' }, { label: 'Status', cell: (r) => <StatusBadge status={r.status || 'Active'} /> }]} />
      {adding && <EmployeeForm onClose={() => setAdding(false)} onDone={() => { setAdding(false); void load(); }} />}
    </div>
  );
}
