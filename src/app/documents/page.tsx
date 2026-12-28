'use client';

import { useMemo, useState } from 'react';
import { PageHeader } from '@/components/ui/PageHeader';
import { createFolder, deleteDocument, getDocuments, uploadFile } from '@/lib/services/documentService';
import { roleIn } from '@/lib/utils/roles';
import { useRows } from '@/features/data';
import { FileCabinet, type Cabinet } from '@/features/FileCabinet';
import { DataTable, Note, useMe } from '@/features/ui';
import s from '@/features/features.module.css';

export default function EmployeeRecordsPage() {
  const me = useMe(); const hr = roleIn(me.role, 'HR_MANAGER'); const people = useRows({ table: 'employees', select: 'id, name, employee_id, department, role', order: 'name', asc: true, skip: !hr }); const [id, setId] = useState(''); const person = people.rows.find((p) => p.id === id);
  const cabinet = useMemo<Cabinet>(() => ({ bucket: 'hr_documents', root: person?.name || 'Files', list: (f) => getDocuments(id, f), folder: (name, f) => createFolder(name, id, f), upload: (file, f) => uploadFile(file, id, f), remove: deleteDocument }), [id, person?.name]);
  return (
    <div className={s.page}>
      <PageHeader group="People" title="Employee records" help="Contracts, certificates and identity papers. Only HR can open them." actions={person && <button type="button" className={s.btn} onClick={() => setId('')}>All employees</button>} />
      {!hr ? <Note>Only HR and administrators can open employee records.</Note> : person ? <FileCabinet key={id} cabinet={cabinet} canAdd canDelete /> : <>
        {people.error && <Note tone="bad">{people.error}</Note>}
        {people.loading ? <p className={s.muted} role="status">Loading…</p> : <DataTable label="Employees" rows={people.rows} onOpen={(r) => setId(r.id)} empty="No employees yet." cols={[{ label: 'Name', cell: (r) => r.name }, { label: 'Number', cell: (r) => r.employee_id || '–' }, { label: 'Job title', cell: (r) => r.role }, { label: 'Department', cell: (r) => r.department || '–' }]} />}
      </>}
    </div>
  );
}
