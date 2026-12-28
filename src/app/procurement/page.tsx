'use client';

import { useEffect, useState } from 'react';
import { Plus, Printer, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { createPurchaseOrder, deletePurchaseOrder, getPurchaseOrders, updatePurchaseOrder, type POLineItem, type PurchaseOrder } from '@/lib/services/resourceService';
import { nextDocNumber } from '@/lib/services/taxAndApprovalService';
import { getCompanySettings, type CompanySettings } from '@/lib/services/settingsService';
import { exportToCSV } from '@/lib/utils/csvExport';
import { printHtml, printPage, rs } from '@/lib/utils/print'; // printHtml escapes every typed value
import { todayLocal } from '@/lib/utils/dates';
import { friendlyError } from '@/lib/utils/errors';
import { roleIn } from '@/lib/utils/roles';
import { askConfirm, notify, showError } from '@/lib/ui/dialogs';
import { useRows, type Row } from '@/features/data';
import { DataTable, Drawer, Facts, Field, Kpis, Note, rupees, showDate, useMe } from '@/features/ui';
import { useOpenNew } from '@/lib/ui/useOpenNew';
import s from '@/features/features.module.css';

/** The same steps the database allows. */
const NEXT: Record<string, [string, string][]> = {
  Draft: [['Pending Approval', 'Send for approval'], ['Cancelled', 'Cancel order']],
  'Pending Approval': [['Approved', 'Approve'], ['Draft', 'Return to draft']],
  Approved: [['Ordered', 'Mark as ordered'], ['Cancelled', 'Cancel order']],
  Ordered: [['Received', 'All received'], ['Partially Received', 'Part received'], ['Cancelled', 'Cancel order']],
  'Partially Received': [['Received', 'All received'], ['Partially Received', 'Update quantities']],
  Received: [['Paid', 'Mark as paid'], ['Cancelled', 'Cancel order']],
  Paid: [['Cancelled', 'Void']], Cancelled: [],
};
const UNITS = ['nos', 'bags', 'MT', 'kg', 'cum', 'sqm', 'rmt', 'litre', 'hours', 'days', 'lump sum'];
const n = (v: unknown) => Number(v || 0);
const lineTotal = (l: POLineItem) => Math.round(n(l.quantity) * n(l.unit_price) * 100) / 100;
const subtotal = (l: POLineItem[] | null | undefined) => (l || []).reduce((a, x) => a + lineTotal(x), 0);
const isLate = (p: PurchaseOrder) => !!p.expected_delivery && ['Approved', 'Ordered', 'Partially Received'].includes(p.status) && p.expected_delivery < todayLocal();
type Form = Pick<PurchaseOrder, 'po_number' | 'vendor_id' | 'order_date'> & { id?: string; project_id: string; expected_delivery: string; gst: string; tax_amount: string; freight_amount: string; discount_amount: string; lines: POLineItem[] };
const emptyLine = (): POLineItem => ({ description: '', quantity: 1, unit_price: 0, unit: 'nos', cost_code_id: '' });

export default function ProcurementPage() {
  const me = useMe();
  const vendors = useRows({ table: 'vendors', order: 'name', asc: true });
  const projects = useRows({ table: 'projects', select: 'id, name, location', order: 'name', asc: true });
  const codes = useRows({ table: 'cost_codes', select: 'id, code, name', order: 'code', asc: true, eq: { is_active: 'true' } });
  const materials = useRows({ table: 'materials', select: 'id, item_name, unit', order: 'item_name', asc: true });
  const [orders, setOrders] = useState<PurchaseOrder[] | null>(null);
  const [error, setError] = useState('');
  const [company, setCompany] = useState<CompanySettings>({});
  
  const [open, setOpen] = useState<PurchaseOrder | null>(null);
  const [got, setGot] = useState<number[] | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => { try { setOrders(await getPurchaseOrders()); setError(''); } catch (e) { setOrders([]); setError(friendlyError(e)); } };
  useEffect(() => { queueMicrotask(() => void load()); void getCompanySettings().then(setCompany).catch(() => {}); }, []);

  const live = (orders || []).filter((p) => !['Draft', 'Cancelled'].includes(p.status));
  const mine = (p: PurchaseOrder) => !!p.created_by && p.created_by === me.authId;

  const start = async (p?: PurchaseOrder) => {
    if (p) { setOpen(null); setForm({ id: p.id, po_number: p.po_number, vendor_id: p.vendor_id, project_id: p.project_id || '', order_date: p.order_date, expected_delivery: p.expected_delivery || '', gst: '', tax_amount: String(p.tax_amount || 0), freight_amount: String(p.freight_amount || 0), discount_amount: String(p.discount_amount || 0), lines: (p.line_items || []).length ? p.line_items!.map((l) => ({ ...l })) : [emptyLine()] }); return; }
    setForm({ po_number: '', vendor_id: '', project_id: '', order_date: todayLocal(), expected_delivery: '', gst: '18', tax_amount: '0', freight_amount: '0', discount_amount: '0', lines: [emptyLine()] });
    try { const num = await nextDocNumber('purchase_orders', 'PO'); setForm((f) => f && { ...f, po_number: f.po_number || num }); } catch (e) { showError(e, 'No order number could be suggested'); }
  };
  const setLine = (i: number, patch: Partial<POLineItem>) => setForm((f) => f && { ...f, lines: f.lines.map((l, k) => (k === i ? { ...l, ...patch } : l)) });
  const sums = (f: Form) => { const sub = subtotal(f.lines); const base = Math.max(0, sub - n(f.discount_amount) + n(f.freight_amount)); const tax = f.gst === '' ? n(f.tax_amount) : Math.round(base * n(f.gst)) / 100; return { sub, tax, total: Math.round((base + tax) * 100) / 100 }; };

  const save = async (send: boolean) => {
    if (!form || busy) return; const f = form; const lines = f.lines.filter((l) => l.description.trim() || n(l.unit_price));
    const bad = !f.vendor_id ? 'Choose a vendor' : !f.po_number.trim() ? 'Enter an order number' : !lines.length ? 'Add at least one item' : lines.some((l) => !l.description.trim()) ? 'Every line needs an item name' : lines.some((l) => !(n(l.quantity) > 0)) ? 'Every quantity must be more than zero' : lines.some((l) => n(l.unit_price) < 0) ? 'A rate cannot be negative' : f.expected_delivery && f.expected_delivery < f.order_date ? 'Delivery cannot be before the order date' : n(f.discount_amount) > subtotal(lines) ? 'The discount is more than the items' : '';
    if (bad) return notify(bad, 'bad');
    setBusy(true); const t = sums({ ...f, lines });
    const body: Partial<PurchaseOrder> = { po_number: f.po_number.trim(), vendor_id: f.vendor_id, project_id: f.project_id || null, order_date: f.order_date, expected_delivery: f.expected_delivery || null, tax_amount: t.tax, freight_amount: n(f.freight_amount), discount_amount: n(f.discount_amount), total_amount: t.total, line_items: lines.map((l) => ({ ...l, description: l.description.trim(), quantity: n(l.quantity), unit_price: n(l.unit_price), cost_code_id: l.cost_code_id || undefined, material_id: materials.rows.find((m) => m.item_name.toLowerCase() === l.description.trim().toLowerCase())?.id })), status: send ? 'Pending Approval' : 'Draft' };
    try { if (f.id) await updatePurchaseOrder(f.id, body); else await createPurchaseOrder(body); notify(`Order ${f.po_number} ${send ? 'sent for approval' : 'saved as a draft'}`); setForm(null); await load(); } catch (e) { showError(e, 'The order was not saved'); } finally { setBusy(false); }
  };
  const move = async (p: PurchaseOrder, next: string, label: string) => {
    if (busy) return;
    if (next === 'Partially Received' && !got) { setGot((p.line_items || []).map((l) => n(l.received))); return; }
    if (next === 'Cancelled' && !(await askConfirm(`${label}: ${p.po_number}?`, { action: label, danger: true, body: 'The cost is taken back out of the project, and received stock is reduced.' }))) return;
    setBusy(true);
    try {
      const reached = await updatePurchaseOrder(p.id!, { status: next, ...(got && next === 'Partially Received' ? { line_items: (p.line_items || []).map((l, i) => ({ ...l, received: Math.min(n(l.quantity), Math.max(0, got[i])) })) } : {}) });
      if (reached === next) notify(`Order ${p.po_number} is now ${next.toLowerCase()}`, 'good', next === 'Received' ? 'Stock and project cost are updated.' : undefined); else notify('Your approval is saved', 'good', 'This amount also needs another approver.');
      setOpen(null); setGot(null); window.dispatchEvent(new Event('buildora:changed')); await load();
    } catch (e) { showError(e, `Could not ${label.toLowerCase()}`); } finally { setBusy(false); }
  };
  const remove = async (p: PurchaseOrder) => { if (!(await askConfirm(`Delete draft ${p.po_number}?`, { action: 'Delete', danger: true, body: 'This cannot be undone.' }))) return; try { await deletePurchaseOrder(p.id!); notify(`Order ${p.po_number} deleted`); setOpen(null); await load(); } catch (e) { showError(e, 'The order was not deleted'); } };
  const print = (p: PurchaseOrder) => {
    const v = vendors.rows.find((x) => x.id === p.vendor_id) as Row | undefined; const site = projects.rows.find((x) => x.id === p.project_id);
    printPage(printHtml({ ...company, company_name: company.company_name }, { kind: ['Draft', 'Pending Approval', 'Cancelled'].includes(p.status) ? `Purchase order (${p.status.toLowerCase()})` : 'Purchase order', number: p.po_number, to: { label: 'Vendor', name: v?.name || p.vendors?.name || '', lines: [v?.address, v?.phone, v?.gstin && `GSTIN ${v.gstin}`] }, facts: [['Order date', showDate(p.order_date)], ['Delivery by', p.expected_delivery ? showDate(p.expected_delivery) : ''], ['Deliver to', site ? [site.name, site.location].filter(Boolean).join(', ') : company.address]], columns: [{ label: 'Item' }, { label: 'Quantity', right: true }, { label: 'Rate (Rs)', right: true }, { label: 'Amount (Rs)', right: true }], rows: (p.line_items || []).map((l) => [l.description, `${l.quantity} ${l.unit || ''}`, rs(l.unit_price), rs(lineTotal(l))]), totals: ([['Items', rs(subtotal(p.line_items))], ['Discount', n(p.discount_amount) ? `- ${rs(p.discount_amount)}` : ''], ['Freight', n(p.freight_amount) ? rs(p.freight_amount) : ''], ['GST', n(p.tax_amount) ? rs(p.tax_amount) : ''], ['Total (Rs)', rs(p.total_amount)]] as [string, string][]).filter(([, x]) => x), words: n(p.total_amount) }));
  };

  const can = me.write && roleIn(me.role, 'PROJECT_MANAGER', 'ENGINEER', 'PURCHASE_HEAD', 'ACCOUNTS_HEAD', 'QS', 'DIRECTOR', 'MD'); const t = form && sums(form); const showForm = form && t;
  useOpenNew(() => void start(), !!can);
  return (
    <div className={s.page}>
      <PageHeader group="Purchasing" title="Purchase orders" help="Order material, get it approved, and record what arrives. Stock and project cost update by themselves." actions={can && <button type="button" className={`${s.btn} ${s.main}`} onClick={() => void start()}><Plus size={16} aria-hidden /> New order</button>} />
      {(error || vendors.error) && <Note tone="bad">{error || vendors.error}</Note>}
      <Kpis items={[{ label: 'Open orders', value: live.filter((p) => !['Received', 'Paid'].includes(p.status)).length }, { label: 'Waiting for approval', value: live.filter((p) => p.status === 'Pending Approval').length }, { label: 'Late deliveries', value: live.filter(isLate).length, tone: live.some(isLate) ? 'negative' : undefined }, { label: 'Received, not paid', value: live.filter((p) => p.status === 'Received').reduce((a, p) => a + n(p.total_amount), 0), money: true }]} />
      <DataTable label="Purchase orders" loading={!orders} rows={(orders || []) as unknown as Row[]}
        tools={(shown) => <button type="button" className={s.btn} disabled={!shown.length} onClick={() => exportToCSV('purchase_orders', ['Order', 'Vendor', 'Project', 'Order date', 'Delivery by', 'Status', 'GST', 'Total'], shown.map((p) => [p.po_number, p.vendors?.name || '', p.projects?.name || (p.project_id ? 'Another project' : 'Head office'), p.order_date, p.expected_delivery || '', p.status, n(p.tax_amount), n(p.total_amount)]))}>Export CSV</button>} onOpen={(r) => { setGot(null); setOpen(r as unknown as PurchaseOrder); }} empty="No purchase orders yet." cols={[{ label: 'Order', cell: (r) => r.po_number }, { label: 'Vendor', cell: (r) => r.vendors?.name || 'Not set' }, { label: 'Project', cell: (r) => r.projects?.name || (r.project_id ? 'Another project' : 'Head office') }, { label: 'Ordered', cell: (r) => showDate(r.order_date) }, { label: 'Delivery by', cell: (r) => <>{showDate(r.expected_delivery)}{isLate(r as unknown as PurchaseOrder) && <> <StatusBadge status="Late" variant="danger" /></>}</> }, ...(me.money ? [{ label: 'Total', right: true, cell: (r: Row) => <b>{rupees(r.total_amount)}</b> }] : []), { label: 'Status', cell: (r) => <StatusBadge status={r.status} /> }]} />

      {open && (
        <Drawer title={open.po_number} sub={<StatusBadge status={open.status} />} onClose={() => { setOpen(null); setGot(null); }} footer={<>
          {can && ['Draft', 'Cancelled'].includes(open.status) && <button type="button" className={`${s.btn} ${s.danger}`} onClick={() => void remove(open)}>Delete</button>}
          <button type="button" className={s.btn} onClick={() => print(open)}><Printer size={16} aria-hidden /> Print or PDF</button>
          {can && open.status === 'Draft' && <button type="button" className={s.btn} onClick={() => void start(open)}>Edit</button>}
          {can && (got ? [['Partially Received', 'Save quantities'] as [string, string]] : [...(NEXT[open.status] || [])].reverse()).filter(([k]) => !(k === 'Approved' && mine(open))).map(([k, label]) => <button key={k} type="button" disabled={busy} className={`${s.btn} ${k === 'Cancelled' ? s.danger : got || k === NEXT[open.status][0][0] ? s.main : ''}`} onClick={() => void move(open, k, label)}>{label}</button>)}
        </>}>
          {open.status === 'Pending Approval' && mine(open) && <Note>You raised this order, so another person must approve it.</Note>}
          <Facts items={[['Vendor', open.vendors?.name], ['Project', open.projects?.name || (open.project_id ? 'Another project' : 'Head office')], ['Order date', showDate(open.order_date)], ['Delivery by', open.expected_delivery ? showDate(open.expected_delivery) : '']]} />
          <DataTable plain label="Items" rows={(open.line_items || []) as unknown as Row[]} empty="No items on this order." cols={[{ label: 'Item', cell: (l) => l.description }, { label: 'Quantity', right: true, cell: (l) => `${l.quantity} ${l.unit || ''}` }, ...(open.status === 'Partially Received' || got ? [{ label: 'Received', right: true, cell: (l: Row) => { const i = (open.line_items || []).indexOf(l as unknown as POLineItem); return got ? <input className={s.input} style={{ width: 96 }} type="number" min="0" max={l.quantity} step="any" aria-label={`Received: ${l.description}`} value={got[i]} onChange={(e) => setGot(got.map((g, k) => (k === i ? n(e.target.value) : g)))} /> : n(l.received); } }] : []), ...(me.money ? [{ label: 'Rate', right: true, cell: (l: Row) => rupees(l.unit_price, 2) }, { label: 'Amount', right: true, cell: (l: Row) => rupees(lineTotal(l as unknown as POLineItem), 2) }] : [])]} />
          {me.money && <Facts items={[['Items', rupees(subtotal(open.line_items), 2)], ['Discount', n(open.discount_amount) ? rupees(open.discount_amount, 2) : ''], ['Freight', n(open.freight_amount) ? rupees(open.freight_amount, 2) : ''], ['GST', rupees(open.tax_amount, 2)], ['Total', rupees(open.total_amount, 2)]]} />}
        </Drawer>
      )}
      {showForm && (
        <Drawer title={form.id ? `Edit ${form.po_number}` : 'New purchase order'} onClose={() => setForm(null)} footer={<><button type="button" className={s.btn} disabled={busy} onClick={() => void save(false)}>Save draft</button><button type="button" className={`${s.btn} ${s.main}`} disabled={busy} onClick={() => void save(true)}>{busy ? 'Saving…' : 'Send for approval'}</button></>}>
          <div className={s.form}>
            <Field label="Vendor"><select value={form.vendor_id} onChange={(e) => setForm({ ...form, vendor_id: e.target.value })}><option value="">Choose a vendor</option>{vendors.rows.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
            <Field label="Order number"><input value={form.po_number} onChange={(e) => setForm({ ...form, po_number: e.target.value })} /></Field>
            <Field label="Charge to"><select value={form.project_id} onChange={(e) => setForm({ ...form, project_id: e.target.value })}><option value="">Head office (no project)</option>{projects.rows.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
            <Field label="Order date"><input type="date" value={form.order_date} onChange={(e) => setForm({ ...form, order_date: e.target.value })} /></Field>
            <Field label="Delivery by"><input type="date" min={form.order_date} value={form.expected_delivery} onChange={(e) => setForm({ ...form, expected_delivery: e.target.value })} /></Field>
          </div>
          <h3 className={s.h3}>Items</h3>
          <datalist id="po-items">{materials.rows.map((m) => <option key={m.id} value={m.item_name} />)}</datalist><datalist id="po-units">{UNITS.map((u) => <option key={u} value={u} />)}</datalist>
          {form.lines.map((l, i) => (
            <div key={i} className={s.line}>
              <Field label="Item" wide><input list="po-items" value={l.description} onChange={(e) => { const m = materials.rows.find((x) => x.item_name === e.target.value); setLine(i, { description: e.target.value, ...(m ? { unit: m.unit } : {}) }); }} /></Field>
              <Field label="Quantity"><input type="number" min="0" step="any" inputMode="decimal" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value as unknown as number })} /></Field>
              <Field label="Unit"><input list="po-units" value={l.unit || ''} onChange={(e) => setLine(i, { unit: e.target.value })} /></Field>
              <Field label="Rate (₹)"><input type="number" min="0" step="0.01" inputMode="decimal" value={l.unit_price} onChange={(e) => setLine(i, { unit_price: e.target.value as unknown as number })} /></Field>
              <Field label="Cost code"><select value={l.cost_code_id || ''} onChange={(e) => setLine(i, { cost_code_id: e.target.value })}><option value="">Not decided</option>{codes.rows.map((c) => <option key={c.id} value={c.id}>{c.code} {c.name}</option>)}</select></Field>
              <div className={s.lineFoot}><b>{rupees(lineTotal(l), 2)}</b>{form.lines.length > 1 && <button type="button" className={`${s.btn} ${s.icon} ${s.danger}`} aria-label={`Remove line ${i + 1}`} onClick={() => setForm({ ...form, lines: form.lines.filter((_, k) => k !== i) })}><Trash2 size={16} /></button>}</div>
            </div>
          ))}
          <div><button type="button" className={s.btn} onClick={() => setForm({ ...form, lines: [...form.lines, emptyLine()] })}><Plus size={16} aria-hidden /> Add item</button></div>
          <div className={s.form}>
            <Field label="Discount (₹)"><input type="number" min="0" step="0.01" value={form.discount_amount} onChange={(e) => setForm({ ...form, discount_amount: e.target.value })} /></Field>
            <Field label="Freight (₹)"><input type="number" min="0" step="0.01" value={form.freight_amount} onChange={(e) => setForm({ ...form, freight_amount: e.target.value })} /></Field>
            <Field label="GST"><select value={form.gst} onChange={(e) => setForm({ ...form, gst: e.target.value })}>{['0', '5', '12', '18', '28'].map((g) => <option key={g} value={g}>{g}%</option>)}<option value="">Type the amount</option></select></Field>
            {form.gst === '' && <Field label="GST amount (₹)"><input type="number" min="0" step="0.01" value={form.tax_amount} onChange={(e) => setForm({ ...form, tax_amount: e.target.value })} /></Field>}
          </div>
          <div className={s.panel}><Facts items={[['Items', rupees(showForm.sub, 2)], ['GST', rupees(showForm.tax, 2)], ['Order total', rupees(showForm.total, 2)]]} /></div>
        </Drawer>
      )}
    </div>
  );
}
