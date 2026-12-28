'use client';

import { useEffect, useRef, useState } from 'react';
import { Download, Plus, Upload } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { computeLineAmounts, deriveBudgetFromBoq, readBoqRows, saveBoqRows, type BoqImportError } from '@/lib/services/boqService';
import { csvNumber, parseCsv } from '@/lib/utils/csvParse';
import { exportToCSV } from '@/lib/utils/csvExport';
import { saveFile } from '@/lib/utils/print';
import { supabase } from '@/lib/supabase/client';
import { askConfirm, askText, notify, showError } from '@/lib/ui/dialogs';
import { insertRow, updateRow, useRows, type Row } from '@/features/data';
import { DataTable, Drawer, Field, Kpis, Note, rupees, useMe } from '@/features/ui';
import s from '@/features/features.module.css';

const num = (v: unknown) => Number(v || 0);
const NEXT: Record<string, [string, string][]> = { draft: [['submitted', 'Send for approval']], submitted: [['approved', 'Approve'], ['draft', 'Return to draft']], approved: [['posted', 'Post as final']] };
const SAMPLE = 'item_code,description,unit,quantity,unit_rate,gst_rate,cost_code\n1.1,"Excavation in soil, up to 3 m",cum,1200,220,18,01.01.002\n1.2,RCC M25 in footings,cum,340,7800,18,01.02.002\n';
const blank = () => ({ item_code: '', description: '', unit: 'cum', quantity: '', unit_rate: '', gst_rate: '18', cost_code_id: '' });

export default function BoqPage() {
  const me = useMe();
  const projects = useRows({ table: 'projects', select: 'id, name', order: 'name', asc: true });
  const [picked, setPicked] = useState(''); const projectId = picked || projects.rows[0]?.id || '';
  const codes = useRows({ table: 'cost_codes', select: 'id, code, name, is_active', order: 'code', asc: true });
  const versions = useRows({ table: 'boq_versions', eq: { project_id: projectId }, order: 'version_no', skip: !projectId });
  const [pickedVersion, setPickedVersion] = useState('');
  const version = versions.rows.find((v) => v.id === pickedVersion) || versions.rows[0];
  const items = useRows({ table: 'boq_items', eq: { boq_version_id: version?.id }, order: 'item_code', asc: true, skip: !version });
  const [edit, setEdit] = useState<(ReturnType<typeof blank> & { id?: string }) | null>(null);
  const [errors, setErrors] = useState<BoqImportError[]>([]);
  const [busy, setBusy] = useState(false); const file = useRef<HTMLInputElement>(null);
  const draft = version?.status === 'draft' && me.write; const code = (id: unknown) => codes.rows.find((c) => c.id === id);
  useEffect(() => { queueMicrotask(() => setErrors([])); }, [projectId, version?.id]);

  const value = items.rows.reduce((a, r) => a + num(r.quantity) * num(r.unit_rate), 0); const gst = items.rows.reduce((a, r) => a + num(r.gst_amount), 0);
  const run = async (what: string, job: () => Promise<unknown>) => { if (busy) return; setBusy(true); try { await job(); } catch (e) { showError(e, what); } finally { setBusy(false); } };

  const newVersion = async (copy: boolean) => {
    const no = Math.max(0, ...versions.rows.map((v) => num(v.version_no))) + 1;
    const title = await askText(copy ? `Revise from version ${version.version_no}` : 'New BOQ version', { label: 'Name', min: 2, action: 'Create', hint: copy ? 'All items are copied, so you can change only what is different.' : 'For example: Tender BOQ' }); if (!title) return;
    await run('The version was not created', async () => {
      const made = await insertRow('boq_versions', { project_id: projectId, version_no: no, title: title.trim(), status: 'draft' });
      if (copy && items.rows.length) { const { error } = await supabase.from('boq_items').insert(items.rows.map((r) => Object.fromEntries(['cost_code_id', 'item_code', 'description', 'unit', 'quantity', 'unit_rate', 'gst_rate', 'gst_amount', 'total_amount', 'currency'].map((k) => [k, r[k]]).concat([['project_id', projectId], ['boq_version_id', made.id]])))); if (error) throw error; }
      setPickedVersion(made.id); await versions.reload(); notify(`Version ${no} created`);
    });
  };
  const saveItem = async (another: boolean) => {
    if (!edit) return; const bad = !edit.item_code.trim() ? 'Enter the item number' : !edit.description.trim() ? 'Describe the work' : !edit.unit.trim() ? 'Enter the unit' : !(num(edit.quantity) > 0) ? 'The quantity must be more than zero' : num(edit.unit_rate) < 0 ? 'The rate cannot be negative' : !edit.cost_code_id ? 'Choose a cost code' : ''; if (bad) return notify(bad, 'bad');
    const { gstAmount, totalAmount } = computeLineAmounts(num(edit.quantity), num(edit.unit_rate), num(edit.gst_rate)); const row = { cost_code_id: edit.cost_code_id, item_code: edit.item_code.trim(), description: edit.description.trim(), unit: edit.unit.trim(), quantity: num(edit.quantity), unit_rate: num(edit.unit_rate), gst_rate: num(edit.gst_rate), gst_amount: gstAmount, total_amount: totalAmount };
    await run('The item was not saved', async () => { if (edit.id) await updateRow('boq_items', edit.id, row); else await insertRow('boq_items', { ...row, project_id: projectId, boq_version_id: version.id, currency: 'INR' }); await items.reload(); notify(`Item ${row.item_code} saved`); setEdit(another ? { ...blank(), cost_code_id: edit.cost_code_id, unit: edit.unit, gst_rate: edit.gst_rate } : null); });
  };
  const removeItem = async () => { if (!edit?.id || !(await askConfirm(`Delete item ${edit.item_code}?`, { action: 'Delete', danger: true }))) return; await run('The item was not deleted', async () => { const { error } = await supabase.from('boq_items').delete().eq('id', edit.id); if (error) throw error; setEdit(null); await items.reload(); }); };

  const handleCsvUpload = async (f?: File) => {
    if (!f || !version) return; if (file.current) file.current.value = '';
    await run('The file was not imported', async () => {
      const known = codes.rows as unknown as { id: string; code: string }[]; const { valid, errors: bad } = readBoqRows(parseCsv(await f.text()), known);
      setErrors(bad); if (bad.length) { notify('Nothing was imported', 'bad', `${bad.length} problem${bad.length > 1 ? 's' : ''} to fix. See the list on the page.`); return; }
      await saveBoqRows(projectId, version.id, valid, known); await items.reload(); notify(`${valid.length} items imported`);
    });
  };
  const handleDeriveBudget = async () => { if (!version || !(await askConfirm('Use this BOQ as the project budget?', { action: 'Set budget', body: 'The current budget lines are replaced with these amounts before GST, by cost code.' }))) return; await run('The budget was not set', async () => { const lines = await deriveBudgetFromBoq(projectId, version.id); notify(`Budget set from version ${version.version_no}`, 'good', `${lines.length} cost codes`); }); };
  const move = (next: string, label: string) => run(`Could not ${label.toLowerCase()}`, async () => { await updateRow('boq_versions', version.id, { status: next }, { status: version.status }); await versions.reload(); notify(`${label}: done`); });

  const error = projects.error || versions.error || items.error || codes.error;
  return (
    <div className={s.page}>
      <PageHeader group="Projects" title="Bill of quantities" help="Price the work by item, keep each revision, and turn the final version into the project budget." actions={<select className={`${s.input} ${s.auto}`} aria-label="Project" value={projectId} onChange={(e) => { setPicked(e.target.value); setPickedVersion(''); }}>{projects.rows.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>} />
      {error && <Note tone="bad">{error}</Note>}
      {version && <Kpis items={[{ label: 'Items', value: items.rows.length }, { label: 'Value before GST', value, money: true }, { label: 'GST', value: gst, money: true }, { label: 'BOQ total', value: value + gst, money: true }]} />}
      <div className={s.bar}>
        <div className={s.group}>
          {version && <select className={`${s.input} ${s.auto}`} aria-label="BOQ version" value={version.id} onChange={(e) => setPickedVersion(e.target.value)}>{versions.rows.map((v) => <option key={v.id} value={v.id}>Version {v.version_no}: {v.title}</option>)}</select>}
          {version && <StatusBadge status={version.status} />}
          {me.write && projectId && <button type="button" className={s.btn} disabled={busy} onClick={() => void newVersion(!!version)}>{version ? 'Revise' : 'Create the first version'}</button>}
          {version && me.write && (NEXT[version.status] || []).filter(([k]) => !(k === 'approved' && version.created_by === me.authId)).map(([k, l]) => <button key={k} type="button" className={s.btn} disabled={busy || !items.rows.length} onClick={() => void move(k, l)}>{l}</button>)}
        </div>
        {version && <div className={s.group}>
          {me.money && <button type="button" className={s.btn} disabled={!items.rows.length} onClick={() => exportToCSV(`BOQ_v${version.version_no}`, ['item_code', 'description', 'unit', 'quantity', 'unit_rate', 'gst_rate', 'cost_code'], items.rows.map((r) => [r.item_code, r.description, r.unit, num(r.quantity), num(r.unit_rate), num(r.gst_rate), code(r.cost_code_id)?.code || '']))}><Download size={15} aria-hidden /> Export</button>}
          {me.money && me.write && <button type="button" className={s.btn} disabled={busy || !items.rows.length} onClick={() => void handleDeriveBudget()}>Set as budget</button>}
          {draft && <><button type="button" className={s.btn} disabled={busy} onClick={() => file.current?.click()}><Upload size={15} aria-hidden /> Import CSV</button><input ref={file} type="file" accept=".csv,text/csv" hidden aria-label="BOQ file" onChange={(e) => void handleCsvUpload(e.target.files?.[0])} /><button type="button" className={`${s.btn} ${s.main}`} onClick={() => setEdit(blank())}><Plus size={16} aria-hidden /> Add item</button></>}
        </div>}
      </div>
      {errors.length > 0 && <Note tone="bad"><b>Fix these rows in the file and import it again.</b><ul>{errors.slice(0, 30).map((e, i) => <li key={i}>Row {e.row}: {e.message}</li>)}</ul>{errors.length > 30 && <p>and {errors.length - 30} more</p>}</Note>}
      {draft && !items.rows.length && !items.loading && <Note>Add items one by one, or import a spreadsheet saved as CSV. <button type="button" className={s.link} onClick={() => saveFile('boq_sample.csv', SAMPLE, 'text/csv')}>Download a sample file</button></Note>}
      {projects.loading || versions.loading || items.loading ? <p className={s.muted} role="status">Loading…</p> : <DataTable label="BOQ items" rows={items.rows} onOpen={draft ? (r) => setEdit({ id: r.id, item_code: r.item_code, description: r.description, unit: r.unit, quantity: String(num(r.quantity)), unit_rate: String(num(r.unit_rate)), gst_rate: String(num(r.gst_rate)), cost_code_id: r.cost_code_id }) : undefined} empty={!projectId ? 'You are not on any project yet.' : version ? 'No items here.' : 'This project has no BOQ yet.'} cols={[{ label: 'Item', cell: (r) => r.item_code }, { label: 'Description', cell: (r) => r.description }, { label: 'Cost code', cell: (r) => code(r.cost_code_id)?.code || '–' }, { label: 'Quantity', right: true, cell: (r) => num(r.quantity).toLocaleString('en-IN') }, { label: 'Unit', cell: (r) => r.unit }, ...(me.money ? [{ label: 'Rate', right: true, cell: (r: Row) => rupees(r.unit_rate, 2) }, { label: 'GST', right: true, cell: (r: Row) => `${num(r.gst_rate)}%` }, { label: 'Total with GST', right: true, cell: (r: Row) => <b>{rupees(r.total_amount)}</b> }] : [])]} />}
      {edit && (
        <Drawer title={edit.id ? `Item ${edit.item_code}` : 'Add item'} onClose={() => setEdit(null)} footer={<>{edit.id ? <button type="button" className={`${s.btn} ${s.danger}`} onClick={() => void removeItem()}>Delete</button> : <button type="button" className={s.btn} disabled={busy} onClick={() => void saveItem(true)}>Save and add another</button>}<button type="button" className={`${s.btn} ${s.main}`} disabled={busy} onClick={() => void saveItem(false)}>Save item</button></>}>
          <div className={s.form}>
            <Field label="Item number"><input value={edit.item_code} onChange={(e) => setEdit({ ...edit, item_code: e.target.value })} /></Field>
            <Field label="Cost code"><select value={edit.cost_code_id} onChange={(e) => setEdit({ ...edit, cost_code_id: e.target.value })}><option value="">Choose a cost code</option>{codes.rows.filter((c) => c.is_active || c.id === edit.cost_code_id).map((c) => <option key={c.id} value={c.id}>{c.code} {c.name}</option>)}</select></Field>
            <Field label="Description of work" wide><textarea value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
            <Field label="Quantity"><input type="number" min="0" step="any" inputMode="decimal" value={edit.quantity} onChange={(e) => setEdit({ ...edit, quantity: e.target.value })} /></Field>
            <Field label="Unit"><input value={edit.unit} onChange={(e) => setEdit({ ...edit, unit: e.target.value })} /></Field>
            <Field label="Rate (₹)"><input type="number" min="0" step="0.01" inputMode="decimal" value={edit.unit_rate} onChange={(e) => setEdit({ ...edit, unit_rate: e.target.value })} /></Field>
            <Field label="GST %"><input type="number" min="0" max="28" step="0.01" value={edit.gst_rate} onChange={(e) => setEdit({ ...edit, gst_rate: e.target.value })} /></Field>
          </div>
          <p className={s.muted}>Total with GST: <b>{rupees(computeLineAmounts(num(edit.quantity), num(edit.unit_rate), num(edit.gst_rate)).totalAmount, 2)}</b></p>
        </Drawer>
      )}
    </div>
  );
}
