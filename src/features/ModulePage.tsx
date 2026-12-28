'use client';
import { useMemo, useState } from 'react';
import { Copy, Download, Plus, Trash2 } from 'lucide-react';
import { InfoTip } from '@/components/ui/InfoTip';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { exportToCSV } from '@/lib/utils/csvExport';
import { currentUserId, plainError, insertNumbered, insertRow, insertRows, updateRow, useRows, type Row } from './data';
import { DataTable, Drawer, Kpis, Note, rupees, showDate, showTime, useMe, type Col } from './ui';
import type { Column, Ctx, Field, Lookup, ModuleDef } from './modules';
import { n, r2, today } from './calc';
import { salaryOf } from '@/lib/services/employeeService';
import { seesPay } from '@/lib/utils/roles';
import { askConfirm } from '@/lib/ui/dialogs';
import { supabase } from '@/lib/supabase/client';
import { useOpenNew } from '@/lib/ui/useOpenNew';
import s from './features.module.css';

const DOC: Record<string, [string, string][]> = { draft: [['submitted', 'Submit for approval'], ['cancelled', 'Cancel']], submitted: [['approved', 'Approve'], ['draft', 'Send back'], ['cancelled', 'Cancel']], approved: [['posted', 'Post'], ['cancelled', 'Cancel']], posted: [['reversed', 'Reverse']], cancelled: [], reversed: [] };
const REF_LABEL: Record<string, (r: Row) => string> = { vendors: (r) => r.name, po_headers: (r) => r.po_number, contractors: (r) => r.name, subcontracts: (r) => r.contract_number, stores: (r) => r.name, equipment: (r) => r.name, employees: (r) => r.name, cost_codes: (r) => `${r.code} ${r.name}`, projects: (r) => r.name, boq_items: (r) => r.description, po_items: (r) => r.description, purchase_requisitions: (r) => r.pr_number };
const start = (fields: Field[]) => Object.fromEntries(fields.map((f) => [f.key, typeof f.default === 'function' ? f.default() : f.default ?? '']));
const typed = (fields: Field[], v: Row) => Object.fromEntries(fields.map((f) => { const x = v[f.key]; if (f.type === 'number' || f.type === 'money') return [f.key, x === '' || x == null ? 0 : n(x)]; if (x === 'true') return [f.key, true]; if (x === 'false') return [f.key, false]; if (f.type === 'datetime' && x) return [f.key, new Date(x).toISOString()]; return [f.key, typeof x === 'string' ? x.trim() || null : x ?? null]; }));
function faults(fields: Field[], v: Row, where = '') {
  return fields.flatMap((f) => { const x = v[f.key]; const none = x === '' || x === null || x === undefined; if (none) return f.required ? [`${where}${f.label} is needed`] : []; const shape = { email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, phone: /^[+\d][\d\s()-]{6,18}$/, gstin: /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/i }; if (f.pattern && !shape[f.pattern].test(String(x).trim())) return [`${where}${f.label} does not look right`]; if (f.type === 'number' || f.type === 'money') { const k = Number(x); if (!Number.isFinite(k)) return [`${where}${f.label} must be a number`]; if (f.min !== undefined && k < f.min) return [`${where}${f.label} must be ${f.min < 1 && f.min > 0 ? 'more than 0' : `at least ${f.min}`}`]; if (f.max !== undefined && k > f.max) return [`${where}${f.label} cannot be more than ${f.max}`]; } return []; });
}

function Refs({ def, projectId, children }: { def: ModuleDef; projectId: string; children: (look: Lookup, options: (f: Field, form?: Row) => [string, string][], reload: () => void) => React.ReactNode }) {
  const all = [...def.fields, ...(def.lines?.fields || [])].filter((f) => f.ref); const { role } = useMe();
  // Rows are loaded without the active/posted filter so older records still show their names; lists for choosing are filtered below.
  const tables = [...new Map([...all.map((f) => [f.ref!.table, f.ref!.byProject] as const), ...def.columns.filter((c) => c.ref).map((c) => [c.ref!, ['po_headers', 'subcontracts', 'stores'].includes(c.ref!)] as const), ...(def.id === 'diary' ? [['projects', false] as const] : [])])];
  const T = (i: number) => { const t = tables[i]; return { table: t?.[0] || 'projects', select: t?.[0] === 'employees' ? `id,name,role,status${seesPay(role) ? ',employee_pay(salary)' : ''}` : '*', eq: t?.[1] ? { project_id: projectId } : undefined, skip: !t || (!!t[1] && !projectId) }; };
  const a = useRows(T(0)), b = useRows(T(1)), c = useRows(T(2)), d = useRows(T(3)), e = useRows(T(4)); const sets = [a, b, c, d, e];
  const map = new Map<string, Row[]>(tables.map((t, i) => [t[0] as string, sets[i]?.rows || []]));
  const look: Lookup = (t, id) => (id ? map.get(t)?.find((r) => r.id === id) : undefined);
  const options = (f: Field, form?: Row): [string, string][] => (map.get(f.ref!.table) || []).filter((r) => Object.entries(f.ref!.eq || {}).every(([k, v]) => String(r[k]) === v) || r.id === form?.[f.key]).map((r) => [r.id, f.ref!.label(r)] as [string, string]).sort((x, y) => x[1].localeCompare(y[1]));
  return <>{children(look, options, () => sets.forEach((x) => void x.reload()))}</>;
}

function Input({ f, v, set, options, id, disabled }: { f: Field; v: unknown; set: (x: string) => void; options: [string, string][]; id: string; disabled?: boolean }) {
  const common = { id, className: s.input, value: String(v ?? ''), 'aria-describedby': f.help ? `${id}-h` : undefined, 'aria-required': f.required || undefined, disabled };
  return (
    <div className={`${s.field} ${f.type === 'textarea' || f.wide ? s.wide : ''}`}>
      <label htmlFor={id}>{f.label}{f.required ? ' *' : ''}</label>
      {f.type === 'textarea' ? <textarea {...common} onChange={(e) => set(e.target.value)} />
        : f.type === 'select' || f.type === 'ref' ? <select {...common} onChange={(e) => set(e.target.value)}>{f.type === 'ref' && <option value="">{options.length ? 'Choose…' : 'Nothing to choose yet'}</option>}{(f.type === 'ref' ? options : (f.options || []).map((o): [string, string] => (Array.isArray(o) ? o : [o, o]))).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
        : <><input {...common} type={f.type === 'date' ? 'date' : f.type === 'datetime' ? 'datetime-local' : f.type === 'text' ? 'text' : 'number'} step="any" min={f.min !== undefined && f.min >= 0 ? 0 : undefined} inputMode={f.type === 'number' || f.type === 'money' ? 'decimal' : undefined} list={f.suggest ? `${id}-l` : undefined} onChange={(e) => set(e.target.value)} />{f.suggest && <datalist id={`${id}-l`}>{f.suggest.map((x) => <option key={x} value={x} />)}</datalist>}</>}
      {f.help && <span className={s.help} id={`${id}-h`}>{f.help}</span>}
    </div>
  );
}

export function ModulePage({ def, projectId, canWrite, canEdit = canWrite, canRemove = false, eyebrow }: { def: ModuleDef; projectId: string; canWrite: boolean; canEdit?: boolean; canRemove?: boolean; eyebrow?: string }) {
  return <Refs def={def} projectId={projectId}>{(look, options, reloadRefs) => <Inner def={def} projectId={projectId} canWrite={canWrite} canEdit={canEdit} canRemove={canRemove} eyebrow={eyebrow} look={look} options={options} reloadRefs={reloadRefs} />}</Refs>;
}

function Inner({ def, projectId, canWrite, canEdit, canRemove, eyebrow, look, options, reloadRefs }: { def: ModuleDef; projectId: string; canWrite: boolean; canEdit: boolean; canRemove: boolean; eyebrow?: string; look: Lookup; options: (f: Field, form?: Row) => [string, string][]; reloadRefs: () => void }) {
  const { money } = useMe(); const [open, setOpen] = useState<Row | null>(null); const [form, setForm] = useState<Row | 'new' | null>(null); const [said, setSaid] = useState('');
  useOpenNew(() => setForm('new'), canWrite); const statusKey = def.flow === 'doc' ? 'status' : def.flow?.field; const data = useRows({ table: def.table, eq: def.company ? {} : { project_id: projectId }, order: def.order || 'created_at', asc: def.asc, skip: !def.company && !projectId });
  const cols = def.columns.filter((c) => money || c.kind !== 'money');
  const text = (c: Column, r: Row): string => { const v = c.get ? c.get(r, look) : r[c.key]; switch (c.kind) { case 'money': return rupees(v); case 'date': return showDate(v as string); case 'datetime': return showTime(v as string); case 'qty': return typeof v === 'string' && Number.isNaN(Number(v)) ? v : String(n(v)); case 'ref': { const x = look(c.ref!, v); return x ? REF_LABEL[c.ref!](x) : v ? 'Not visible to you' : '–'; } default: return String(v ?? '–').replace(/_/g, ' '); } };
  const table: Col[] = cols.map((c) => ({ label: c.label, right: c.kind === 'money' || c.kind === 'qty', cell: (r) => (c.kind === 'status' ? <StatusBadge status={text(c, r)} /> : text(c, r)) }));
  const done = (msg: string) => { setSaid(msg); void data.reload(); reloadRefs(); };
  const csv = (shown: Row[]) => <button type="button" className={s.btn} disabled={!shown.length} onClick={() => exportToCSV(`${def.id}-${today()}`, cols.map((c) => c.label), shown.map((r) => cols.map((c) => (c.kind === 'money' ? n(c.get ? c.get(r, look) : r[c.key]) : text(c, r).replace(/^([=+@]|-(?!\d))/, "'$1")))))}><Download size={16} aria-hidden /> Export CSV</button>;
  const add = canWrite && <button type="button" className={`${s.btn} ${s.main}`} onClick={() => { setSaid(''); setForm('new'); }}><Plus size={16} aria-hidden /> New {def.one}</button>;
  return (
    <>
      {eyebrow ? <PageHeader group={eyebrow} title={def.title} help={def.about} actions={add} /> : <div className={s.bar}><div className={s.titleRow}><h2 className={s.h3}>{def.title}</h2><InfoTip label={`About ${def.title.toLowerCase()}`} text={def.about} /></div><div className={s.group}>{add}</div></div>}
      {def.kpis && !data.loading && !data.error && <Kpis items={def.kpis(data.rows, look)} />}
      {said && <Note tone="good">{said}</Note>}
      {data.error ? <Note tone="bad">{data.error} <button type="button" className={s.link} onClick={() => void data.reload()}>Try again</button></Note> : data.loading ? <p className={s.muted} role="status">Loading {def.title.toLowerCase()}…</p> : (
        <>
          <DataTable label={def.title} cols={table} rows={data.rows} tools={csv} onOpen={(r) => { setSaid(''); setOpen(r); }} empty={<>{def.empty}{canWrite && <button type="button" className={`${s.btn} ${s.main}`} onClick={() => setForm('new')}><Plus size={16} aria-hidden /> New {def.one}</button>}</>} />
          {data.rows.length >= 1000 && <p className={s.muted}>Showing the latest 1,000.</p>}
        </>)}
      {form && <Editor key={form === 'new' ? 'new' : form.id} def={def} row={form === 'new' ? null : form} projectId={projectId} look={look} options={options} onClose={() => setForm(null)} onDone={(m) => { setForm(null); setOpen(null); done(m); }} />}
      {open && !form && <Details def={def} row={open} look={look} projectId={projectId} canWrite={canEdit} canRemove={canRemove} text={text} cols={cols} onEdit={() => setForm(open)} onClose={() => setOpen(null)} onDone={(m) => { setOpen(null); done(m); }} />}
    </>
  );
}

function withContext(v: Row, look: Lookup): Row { return { ...v, _retention_pct: look('subcontracts', v.subcontract_id)?.retention_pct, _salary: v.employee_id ? salaryOf(look('employees', v.employee_id) || {}) : 0 }; }
const clean = (v: Row) => Object.fromEntries(Object.entries(v).filter(([k]) => !k.startsWith('_')));

function Editor({ def, row, projectId, look, options, onClose, onDone }: { def: ModuleDef; row: Row | null; projectId: string; look: Lookup; options: (f: Field, form?: Row) => [string, string][]; onClose: () => void; onDone: (m: string) => void }) {
  const { money, employeeId } = useMe(); const draftKey = `bh.draft.${def.id}.${projectId}`;
  // A half-written entry survives a lost connection or a closed tab.
  const saved = useMemo(() => { if (row) return null; try { return JSON.parse(localStorage.getItem(draftKey) || 'null') as { v: Row; l: Row[] } | null; } catch { return null; } }, [row, draftKey]);
  const local = (x: unknown, f: Field) => { if (f.type !== 'datetime' || !x) return x ?? ''; const d = new Date(String(x)); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };
  const [v, setV] = useState<Row>(() => (row ? Object.fromEntries(def.fields.map((f) => [f.key, typeof row[f.key] === 'boolean' ? String(row[f.key]) : local(row[f.key], f)])) : saved?.v || Object.fromEntries(Object.entries(start(def.fields)).map(([k, x]) => [k, x === 'me' ? employeeId || '' : x]))));
  const blank = () => start(def.lines?.fields || []); const [lines, setLines] = useState<Row[]>(() => (row ? [] : saved?.l || (def.lines && !def.lines.optional && !def.lines.fixed ? [blank()] : [])));
  const [errs, setErrs] = useState<string[]>([]); const [busy, setBusy] = useState(false);
  const keep = (nv: Row, nl: Row[]) => { if (!row) try { localStorage.setItem(draftKey, JSON.stringify({ v: nv, l: nl })); } catch { /* private mode: the draft is simply not kept */ } };
  const change = async (f: Field, x: string) => {
    const nv = { ...v, [f.key]: x }; setV(nv); keep(nv, lines);
    if (def.lines?.from?.field === f.key) { if (!x) { if (def.lines.fixed) setLines([]); return; } try { const l = await def.lines.from.load(x); setLines(l.length || def.lines.fixed ? l : [blank()]); keep(nv, l); setErrs(def.lines.fixed && !l.length ? ['Everything on this order has already been received'] : []); } catch (e) { setErrs([(e as Error).message]); } }
  };
  const line = (i: number, k: string, x: string) => { const nl = lines.map((l, j) => (j === i ? { ...l, [k]: x } : l)); setLines(nl); keep(v, nl); };
  const save = async () => {
    if (busy) return; const L = def.lines; const found = [...faults(def.fields, v), ...(row || !L ? [] : lines.flatMap((l, i) => faults(L.fields, l, `Line ${i + 1}: `))), ...(row || !L || L.optional || lines.length ? [] : [`Add at least one line under “${L.title}”`])];
    if (found.length) { setErrs(found); return; } setBusy(true); setErrs([]);
    try {
      const uid = await currentUserId(); const ctx: Ctx = { projectId, userId: uid, look }; const val = withContext(typed(def.fields, v), look);
      const ls = (row ? [] : lines).map((l) => { const t = typed(L!.fields, l); return { ...t, ...(l.cost_code_id ? { cost_code_id: l.cost_code_id } : {}), ...(L!.compute?.(t) || {}) }; });
      const wrong = await (def.check && !(row && def.id === 'diary') ? def.check(val, ls, ctx) : []); if (wrong.length) { setErrs(wrong); setBusy(false); return; }
      const body = clean({ ...val, ...(def.compute?.(val, ls) || {}) });
      if (row) { await updateRow(def.table, row.id, body); onDone(`${def.one[0].toUpperCase()}${def.one.slice(1)} updated.`); return; }
      const full = { ...body, ...(def.company ? {} : { project_id: projectId }), ...(def.plain ? {} : { created_by: uid }) };
      const made = def.number ? await insertNumbered(def.table, def.number.field, def.number.prefix, full) : await insertRow(def.table, full);
      if (L && ls.length) try { await insertRows(L.table, ls.map((l) => ({ ...l, [L.fk]: made.id, project_id: projectId, created_by: uid }))); }
      catch (e) { if (def.flow === 'doc') await updateRow(def.table, made.id, { status: 'cancelled' }).catch(() => {}); throw new Error(`The lines could not be saved, so this was cancelled. ${(e as Error).message}`); }
      if (def.id === 'drawings') { await supabase.from('drawings').update({ status: 'superseded' }).eq('project_id', projectId).eq('drawing_number', made.drawing_number).neq('id', made.id); }
      try { localStorage.removeItem(draftKey); } catch { /* nothing to clear */ }
      onDone(`${def.number ? made[def.number.field] : `New ${def.one}`} saved.`);
    } catch (e) { setErrs([(e as Error).message]); setBusy(false); }
  };
  const L = def.lines; const total = L?.total && money ? r2(lines.reduce((a, l) => a + L.total!(l), 0)) : null; const vis = (f: Field) => money || f.type !== 'money';
  const preview = def.compute && money ? def.compute(withContext(typed(def.fields, v), look), lines) : null; const pv: [string, string][] = [['retention_amount', 'Retention'], ['gst_amount', 'GST'], ['tds_amount', 'TDS'], ['amount', 'Amount'], ['total_amount', 'Total'], ['total_cost', 'Cost'], ['net_payable', 'Pay now'], ['allocated_cost', 'Cost']];
  return (
    <Drawer title={row ? `Edit ${def.one}` : `New ${def.one}`} onClose={onClose} footer={<><button type="button" className={s.btn} onClick={onClose}>Close</button><button type="button" className={`${s.btn} ${s.main}`} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : row ? 'Save changes' : def.flow === 'doc' ? 'Save draft' : 'Save'}</button></>}>
      {errs.length > 0 && <Note tone="bad">{errs.length === 1 ? errs[0] : <>Please fix:<ul>{errs.map((e, i) => <li key={i}>{e}</li>)}</ul></>}</Note>}
      {saved && !row && <Note>Your unsaved entry was restored. <button type="button" className={s.link} onClick={() => { localStorage.removeItem(draftKey); setV(start(def.fields)); setLines(L && !L.optional && !L.fixed ? [blank()] : []); }}>Start fresh</button></Note>}
      <div className={s.form}>{def.fields.filter(vis).map((f) => <Input key={f.key} id={`f-${f.key}`} f={f} v={v[f.key]} set={(x) => void change(f, x)} options={f.ref ? options(f, v) : []} />)}</div>
      {L && !row && <>
        <h3 className={s.h3}>{L.title}</h3>
        {L.fixed && !lines.length && <p className={s.muted}>Choose an order to list what is still to arrive.</p>}
        {lines.map((l, i) => <div key={i} className={s.line} role="group" aria-label={`Line ${i + 1}`}>
          {L.fields.filter(vis).map((f) => <Input key={f.key} id={`l-${i}-${f.key}`} f={f} v={l[f.key]} set={(x) => line(i, f.key, x)} options={f.ref ? options(f, l) : []} disabled={L.fixed && f.type === 'ref'} />)}
          <div className={s.lineFoot}><span className={s.muted}>{L.total && money ? rupees(L.total(l), 2) : ''}</span><button type="button" className={`${s.btn} ${s.danger}`} onClick={() => { const nl = lines.filter((_, j) => j !== i); setLines(nl); keep(v, nl); }} aria-label={`Remove line ${i + 1}`}><Trash2 size={15} aria-hidden /> Remove</button></div>
        </div>)}
        {!L.fixed && <button type="button" className={s.btn} onClick={() => setLines([...lines, blank()])}><Plus size={16} aria-hidden /> Add line</button>}
      </>}
      {total !== null && <p className={s.h3}>Total with GST: {rupees(total, 2)}</p>}
      {preview && !L && <dl className={s.facts}>{pv.filter(([k]) => k in preview && preview[k] !== undefined).map(([k, t]) => <div key={k}><dt>{t}</dt><dd>{rupees(preview[k], 2)}</dd></div>)}</dl>}
    </Drawer>
  );
}

function Details({ def, row, look, projectId, canWrite, canRemove, text, cols, onEdit, onClose, onDone }: { def: ModuleDef; row: Row; look: Lookup; projectId: string; canWrite: boolean; canRemove: boolean; text: (c: Column, r: Row) => string; cols: Column[]; onEdit: () => void; onClose: () => void; onDone: (m: string) => void }) {
  const me = useMe(); const L = def.lines; const lines = useRows({ table: L?.table || 'projects', eq: { [L?.fk || 'id']: row.id }, order: 'created_at', asc: true, skip: !L }); const [errs, setErrs] = useState<string[]>([]); const [busy, setBusy] = useState(''); const [ask, setAsk] = useState(''); const [copied, setCopied] = useState(false);
  const key = def.flow === 'doc' ? 'status' : def.flow?.field || ''; const now = row[key] as string; const moves = !canWrite ? [] : def.flow === 'doc' ? DOC[now] || [] : def.flow?.moves[now] || [];
  const mine = def.flow === 'doc' && !!row.created_by && row.created_by === me.authId;
  const approval = def.flow === 'doc' && now === 'submitted';
  const move = async (next: string, label: string) => {
    if (busy) return; if (['cancelled', 'reversed', 'revoked'].includes(next) && ask !== next) { setAsk(next); return; } setBusy(next); setErrs([]);
    try {
      const uid = await currentUserId(); const ctx: Ctx = { projectId, userId: uid, look }; const bad = def.before ? await def.before(row, next, ctx) : []; if (bad.length) { setErrs(bad); setBusy(''); return; }
      const stamp = def.flow !== 'doc' ? Object.fromEntries(Object.entries(def.flow?.stamp?.[next] || {}).map(([k, x]) => [k, x === 'today' as unknown as Row ? today() : x])) : {};
      const extra = def.id === 'milestones' ? (next === 'achieved' ? { actual_date: row.actual_date || today() } : next === 'pending' ? { actual_date: null } : {}) : {};
      const saved = await updateRow(def.table, row.id, { [key]: next, ...stamp, ...extra, ...(next === 'approved' && def.flow === 'doc' ? { approved_by: uid } : {}) }, { [key]: now });
      if (saved[key] !== next) { onDone('Your approval is saved. This amount also needs another approver.'); return; }
      if (def.after) await def.after(row, next, ctx);
      onDone(`${label}: done.`);
    } catch (e) { setErrs([(e as Error).message]); setBusy(''); }
  };
  const remove = async () => {
    if (busy || !(await askConfirm(`Delete this ${def.one}?`, { action: 'Delete', danger: true, body: 'This cannot be undone.' }))) return; setBusy('delete');
    const { data, error } = await supabase.from(def.table).delete().eq('id', row.id).select('id'); setBusy('');
    if (error) setErrs([error.code === '23503' ? `Other records use this ${def.one}, so it cannot be deleted. Mark it inactive instead.` : plainError(error).message]); else if (!data?.length) setErrs(['Your role does not allow deleting this.']); else onDone('Deleted.');
  };
  const editable = canWrite && (def.editable || (def.flow === 'doc' && now === 'draft' && !L)); const extra: [string, string][] = [['subtotal', 'Before GST'], ['cgst_amount', 'CGST'], ['sgst_amount', 'SGST'], ['igst_amount', 'IGST'], ['retention_amount', 'Retention'], ['gst_amount', 'GST'], ['tds_amount', 'TDS']];
  const more = def.fields.filter((f) => !cols.some((c) => c.key === f.key) && (me.money || f.type !== 'money') && !f.ref);
  return (
    <Drawer title={text(cols[0], row)} sub={key ? <StatusBadge status={now} /> : undefined} onClose={onClose} footer={<>
      {def.share && <button type="button" className={s.btn} onClick={async () => { try { await navigator.clipboard.writeText(def.share!(row, lines.rows, look)); setCopied(true); } catch { setErrs(['This browser did not allow copying.']); } }}><Copy size={16} aria-hidden /> {copied ? 'Copied' : 'Copy for WhatsApp'}</button>}
      {def.remove && canRemove && <button type="button" className={`${s.btn} ${s.danger}`} disabled={!!busy} onClick={() => void remove()}>Delete</button>}
      {editable && <button type="button" className={s.btn} onClick={onEdit}>Edit</button>}
      {[...moves].reverse().filter(([next]) => !(next === 'approved' && mine && approval)).map(([next, label]) => { const risky = ['cancelled', 'reversed', 'revoked', 'rejected'].includes(next); return <button key={next} type="button" disabled={!!busy} className={`${s.btn} ${risky ? s.danger : next === moves[0][0] ? s.main : ''}`} onClick={() => void move(next, label)}>{busy === next ? 'Working…' : ask === next ? `Yes, ${label.toLowerCase()}` : label}</button>; })}
    </>}>
      {errs.length > 0 && <Note tone="bad">{errs.length === 1 ? errs[0] : <ul>{errs.map((e) => <li key={e}>{e}</li>)}</ul>}</Note>}
      {ask && !errs.length && <Note tone="warn">This cannot be undone. Press again to confirm.</Note>}
      {approval && mine && <Note>You created this, so someone else must approve it.</Note>}
      {def.flow === 'doc' && now === 'approved' && def.postNote && <Note>Posting locks this record and {def.postNote}.</Note>}
      <dl className={s.facts}>{cols.slice(1).filter((c) => c.key !== key).map((c) => <div key={c.key}><dt>{c.label}</dt><dd>{text(c, row)}</dd></div>)}
        {more.map((f) => <div key={f.key} className={f.type === 'textarea' ? s.wide : ''}><dt>{f.label}</dt><dd>{f.type === 'date' ? showDate(row[f.key]) : f.key === 'is_interstate' ? (row[f.key] ? 'Other state (IGST)' : 'Same state (CGST + SGST)') : f.key === 'file_link' && /^https:\/\//i.test(row[f.key] || '') ? <a href={row[f.key]} target="_blank" rel="noreferrer" className={s.link}>Open file</a> : String(row[f.key] ?? '–').replace(/_/g, ' ')}</dd></div>)}
        {me.money && extra.filter(([k]) => n(row[k]) && !cols.some((c) => c.key === k) && !more.some((f) => f.key === k)).map(([k, t]) => <div key={k}><dt>{t}</dt><dd>{rupees(row[k], 2)}</dd></div>)}
        <div><dt>Created</dt><dd>{showTime(row.created_at)}</dd></div></dl>
      {L && <><h3 className={s.h3}>{L.title}</h3>{lines.error ? <Note tone="bad">{lines.error}</Note> : lines.loading ? <p className={s.muted}>Loading…</p> : <DataTable plain label={L.title} empty="No lines." rows={lines.rows} cols={[...L.fields.filter((f) => me.money || f.type !== 'money').map((f): Col => ({ label: f.label, right: f.type === 'number' || f.type === 'money', cell: (r) => (f.ref ? (look(f.ref.table, r[f.key]) ? f.ref.label(look(f.ref.table, r[f.key])!) : '–') : f.type === 'money' ? rupees(r[f.key], 2) : f.type === 'number' ? n(r[f.key]) : r[f.key] || '–') })), ...(me.money && L.total ? [{ label: 'Total', right: true, cell: (r: Row) => rupees(r.line_total, 2) }] : [])]} />}</>}
    </Drawer>
  );
}
