'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Plus, Printer } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { computeClientInvoice, computeProjectMargin } from '@/lib/services/phase3Service';
import { computeIndianTax, nextDocNumber } from '@/lib/services/taxAndApprovalService';
import { getCompanySettings, type CompanySettings } from '@/lib/services/settingsService';
import { buildGstSummaryCsv, buildTallyVoucherXml, gstRows, postedInvoices, salesVouchers } from '@/lib/utils/tallyExport';
import { printHtml, printPage, rs, saveFile } from '@/lib/utils/print';
import { daysFromToday, todayLocal } from '@/lib/utils/dates';
import { askConfirm, notify, showError } from '@/lib/ui/dialogs';
import { insertRow, updateRow, useRows, type Row } from '@/features/data';
import { DataTable, Drawer, Facts, Field, Kpis, Note, rupees, showDate, Tabs, useMe } from '@/features/ui';
import { useOpenNew } from '@/lib/ui/useOpenNew';
import s from '@/features/features.module.css';

const KINDS: [string, string][] = [['progress', 'Progress (RA bill)'], ['milestone', 'Milestone'], ['cost_plus', 'Cost plus']];
const MODES = ['NEFT', 'RTGS', 'UPI', 'Cheque', 'Cash'];
const NEXT: Record<string, [string, string][]> = { draft: [['submitted', 'Send for approval'], ['cancelled', 'Cancel']], submitted: [['approved', 'Approve'], ['draft', 'Return to draft']], approved: [['posted', 'Post'], ['cancelled', 'Cancel']], posted: [['reversed', 'Reverse']] };
const num = (v: unknown) => Number(v || 0);
const blankInvoice = () => ({ invoice_number: '', client_id: '', billing_type: 'progress', gross_amount: '', retention_pct: '5', gst_rate: '18', is_interstate: 'false', due_date: daysFromToday(30) });

export default function BillingPage() {
  const me = useMe();
  const projects = useRows({ table: 'projects', select: 'id, name, client_id, retention_pct, contract_value, location', order: 'name', asc: true });
  const clients = useRows({ table: 'clients', order: 'name', asc: true });
  const [picked, setPicked] = useState('');
  const projectId = picked || projects.rows[0]?.id || '';
  const project = projects.rows.find((p) => p.id === projectId);
  const by = { eq: { project_id: projectId }, skip: !projectId };
  const invoices = useRows({ table: 'client_invoices', order: 'created_at', ...by });
  const aging = useRows({ table: 'v_receivables_aging', order: 'due_date', asc: true, ...by });
  const receipts = useRows({ table: 'client_receipts', order: 'receipt_date', ...by });
  const margins = useRows({ table: 'v_project_margin', ...by });
  const [company, setCompany] = useState<CompanySettings>({});
  const [tab, setTab] = useState<'invoices' | 'due' | 'receipts'>('invoices');
  const [open, setOpen] = useState<Row | null>(null);
  const [invoice, setInvoice] = useState<ReturnType<typeof blankInvoice> | null>(null);
  const [receipt, setReceipt] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { void getCompanySettings().then(setCompany).catch(() => {}); }, []);
  const client = useCallback((id: unknown) => clients.rows.find((c) => c.id === id), [clients.rows]);
  const reload = () => Promise.all([invoices.reload(), aging.reload(), receipts.reload(), margins.reload()]);

  const totals = useMemo(() => ({ received: aging.rows.reduce((a, r) => a + num(r.received_amount), 0), due: aging.rows.reduce((a, r) => a + num(r.balance_due), 0), late: aging.rows.filter((r) => num(r.days_overdue) > 0 && num(r.balance_due) > 0).length, held: aging.rows.reduce((a, r) => a + num(r.retention_due), 0) }), [aging.rows]);
  const m = margins.rows[0] || {}; const margin = computeProjectMargin(num(m.total_billed), num(m.total_actual_cost));

  const amounts = (v: Row) => {
    const base = computeClientInvoice(num(v.gross_amount), num(v.retention_pct), num(v.gst_rate));
    return { ...base, taxable: Math.max(0, Math.round((num(v.gross_amount) - base.retentionAmount) * 100) / 100), tax: computeIndianTax({ taxableAmount: Math.max(0, num(v.gross_amount) - base.retentionAmount), gstRate: num(v.gst_rate), isInterstate: String(v.is_interstate) === 'true' }) };
  };

  const fileName = (project?.name || 'project').replace(/[^\w-]+/g, '_');
  const handleExportTallyXml = () => {
    const list = salesVouchers(forExport(), project?.name || 'Project');
    saveFile(`tally_${fileName}.xml`, buildTallyVoucherXml(list, company.company_name || 'Your company'), 'application/xml'); notify(`${list.length} posted invoice${list.length === 1 ? '' : 's'} exported`);
  };
  const handleExportGstCsv = () => {
    const list = gstRows(forExport());
    saveFile(`gst_${fileName}.csv`, buildGstSummaryCsv(list), 'text/csv'); notify(`${list.length} posted invoice${list.length === 1 ? '' : 's'} exported`);
  };

  const forExport = () => postedInvoices(invoices.rows, (id) => client(id)?.name);

  const handleGenerateInvoice = async () => {
    if (!invoice || busy) return; const gross = num(invoice.gross_amount);
    if (!invoice.client_id) return notify('Choose the client', 'bad'); if (!(gross > 0)) return notify('Enter the value of work done', 'bad'); if (!(num(invoice.retention_pct) >= 0 && num(invoice.retention_pct) <= 100)) return notify('Retention must be between 0 and 100%', 'bad');
    setBusy(true); const a = amounts(invoice);
    try {
      await insertRow('client_invoices', { project_id: projectId, client_id: invoice.client_id, invoice_number: invoice.invoice_number.trim(), billing_type: invoice.billing_type, gross_amount: gross, retention_pct: num(invoice.retention_pct), retention_amount: a.retentionAmount, gst_rate: num(invoice.gst_rate), gst_amount: a.tax.totalGst, is_interstate: invoice.is_interstate === 'true', cgst_rate: a.tax.cgstRate, cgst_amount: a.tax.cgstAmount, sgst_rate: a.tax.sgstRate, sgst_amount: a.tax.sgstAmount, igst_rate: a.tax.igstRate, igst_amount: a.tax.igstAmount, net_receivable: a.tax.netPayable, due_date: invoice.due_date, currency: 'INR', status: 'draft' });
      notify(`Invoice ${invoice.invoice_number} saved as a draft`); setInvoice(null); await reload();
    } catch (e) { showError(e, 'The invoice was not saved'); } finally { setBusy(false); }
  };
  const newInvoice = async () => {
    const f = blankInvoice(); setInvoice({ ...f, client_id: project?.client_id || '', retention_pct: String(project?.retention_pct ?? 5), is_interstate: 'false' });
    try { const invoice_number = await nextDocNumber('client_invoices', 'RA'); setInvoice((v) => v && { ...v, invoice_number: v.invoice_number || invoice_number }); } catch (e) { showError(e, 'No invoice number could be suggested'); }
  };
  useOpenNew(() => void newInvoice(), me.write && !!project);
  const move = async (inv: Row, next: string, label: string) => {
    if (busy) return; if (['cancelled', 'reversed'].includes(next) && !(await askConfirm(`${label} invoice ${inv.invoice_number}?`, { action: label, danger: true, body: next === 'reversed' ? 'The billed amount is taken back out of the reports.' : 'A cancelled invoice cannot be used again.' }))) return;
    setBusy(true);
    try { const saved = await updateRow('client_invoices', inv.id, { status: next }, { status: inv.status }); notify(saved.status === next ? `Invoice ${inv.invoice_number}: ${label.toLowerCase()} done` : 'Your approval is saved', 'good', saved.status === next ? undefined : 'This amount also needs another approver.'); setOpen(null); window.dispatchEvent(new Event('buildora:changed')); await reload(); }
    catch (e) { showError(e, `Could not ${label.toLowerCase()}`); } finally { setBusy(false); }
  };
  const handleRecordReceipt = async () => {
    if (!receipt || busy) return; if (!receipt.invoice_id) return notify('Choose the invoice', 'bad'); if (!(num(receipt.amount) > 0)) return notify('Enter the amount received', 'bad'); if (receipt.receipt_date > todayLocal()) return notify('The receipt date cannot be in the future', 'bad');
    setBusy(true);
    try { await insertRow('client_receipts', { project_id: projectId, invoice_id: receipt.invoice_id, receipt_date: receipt.receipt_date, amount: num(receipt.amount), receipt_type: receipt.receipt_type, payment_mode: receipt.payment_mode, reference_no: receipt.reference_no?.trim() || null, currency: 'INR' }); notify(`${rupees(receipt.amount)} recorded`); setReceipt(null); await reload(); }
    catch (e) { showError(e, 'The receipt was not saved'); } finally { setBusy(false); }
  };
  const print = (inv: Row) => {
    const c = client(inv.client_id); const taxable = num(inv.gross_amount) - num(inv.retention_amount); const t: [string, string][] = [['Value of work', rs(inv.gross_amount)], [`Less retention (${num(inv.retention_pct)}%)`, `- ${rs(inv.retention_amount)}`], ['Taxable value', rs(taxable)]];
    if (inv.is_interstate) t.push([`IGST ${num(inv.gst_rate)}%`, rs(inv.gst_amount)]); else t.push([`CGST ${num(inv.gst_rate) / 2}%`, rs(inv.cgst_amount ?? num(inv.gst_amount) / 2)], [`SGST ${num(inv.gst_rate) / 2}%`, rs(inv.sgst_amount ?? num(inv.gst_amount) / 2)]);
    t.push(['Amount payable (Rs)', rs(inv.net_receivable)]);
    printPage(printHtml(company, { kind: inv.status === 'posted' ? 'Tax invoice' : `Invoice (${inv.status})`, number: inv.invoice_number, to: { label: 'Bill to', name: c?.name || 'Client', lines: [c?.address, c?.gstin && `GSTIN ${c.gstin}`] }, facts: [['Date', showDate(inv.created_at)], ['Due date', showDate(inv.due_date)], ['Project', project?.name], ['Place of work', project?.location]], columns: [{ label: 'Description' }, { label: 'SAC' }, { label: 'Amount (Rs)', right: true }], rows: [[`${KINDS.find(([k]) => k === inv.billing_type)?.[1] || 'Works contract'}: ${project?.name}`, company.sac_code || '9954', rs(inv.gross_amount)]], totals: t, words: num(inv.net_receivable), notes: ['Retention is held by the client and is billed for release after the agreed period.', ...(company.bank_details ? [`Pay to: ${company.bank_details}`] : [])] }));
  };

  const error = projects.error || invoices.error || aging.error || receipts.error; const loading = projects.loading || invoices.loading; const posted = aging.rows.filter((r) => num(r.balance_due) > 0 || num(r.retention_due) > 0); const a = invoice && amounts(invoice);
  if (!me.money) return <div className={s.page}><PageHeader title="Client billing" /><Note>Your role does not include billing.</Note></div>;
  return (
    <div className={s.page}>
      <PageHeader group="Commercial" title="Client billing" help="Raise running account bills with GST, record money received, and see who still owes you." actions={<>
        <select className={`${s.input} ${s.auto}`} aria-label="Project" value={projectId} onChange={(e) => setPicked(e.target.value)}>{projects.rows.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        {me.write && <button type="button" className={`${s.btn} ${s.main}`} disabled={!projectId} onClick={() => void newInvoice()}><Plus size={16} aria-hidden /> New invoice</button>}
      </>} />
      {error && <Note tone="bad">{error}</Note>}
      <Kpis items={[{ label: 'Billed before GST', value: num(m.total_billed), money: true, meta: 'Posted invoices' }, { label: 'Received', value: totals.received, money: true }, { label: 'Still due', value: totals.due, money: true, tone: totals.late ? 'negative' : undefined, meta: totals.late ? `${totals.late} overdue` : 'Nothing overdue' }, { label: 'Retention held by client', value: totals.held, money: true }, { label: 'Margin', value: margin.margin, money: true, tone: margin.margin < 0 ? 'negative' : 'positive', meta: `${margin.marginPct}% of billed value` }]} />
      <div className={s.bar}>
        <Tabs label="Billing sections" value={tab} onChange={setTab} items={[['invoices', `Invoices (${invoices.rows.length})`], ['due', 'Money due'], ['receipts', 'Receipts']]} />
        <div className={s.group}>
          <button type="button" className={s.btn} onClick={handleExportTallyXml} disabled={!invoices.rows.some((i) => i.status === 'posted')}><Download size={15} aria-hidden /> Tally XML</button>
          <button type="button" className={s.btn} onClick={handleExportGstCsv} disabled={!invoices.rows.some((i) => i.status === 'posted')}><Download size={15} aria-hidden /> GST summary</button>
          {me.write && <button type="button" className={s.btn} disabled={!posted.length} onClick={() => setReceipt({ invoice_id: posted[0].invoice_id, amount: num(posted[0].balance_due) || num(posted[0].retention_due), receipt_type: num(posted[0].balance_due) > 0 ? 'payment' : 'retention', receipt_date: todayLocal(), payment_mode: 'NEFT', reference_no: '' })}>Record money received</button>}
        </div>
      </div>
      {loading ? <p className={s.muted} role="status">Loading…</p> : tab === 'invoices' ? (
        <DataTable label="Invoices" rows={invoices.rows} onOpen={setOpen} empty={projectId ? 'No invoices for this project yet.' : 'You are not on any project yet.'} cols={[{ label: 'Invoice', cell: (r) => r.invoice_number }, { label: 'Client', cell: (r) => client(r.client_id)?.name || 'Not set' }, { label: 'Type', cell: (r) => KINDS.find(([k]) => k === r.billing_type)?.[1] }, { label: 'Value of work', right: true, cell: (r) => rupees(r.gross_amount) }, { label: 'Retention', right: true, cell: (r) => rupees(r.retention_amount) }, { label: 'GST', right: true, cell: (r) => rupees(r.gst_amount) }, { label: 'To receive', right: true, cell: (r) => <b>{rupees(r.net_receivable)}</b> }, { label: 'Due', cell: (r) => showDate(r.due_date) }, { label: 'Status', cell: (r) => <StatusBadge status={r.status} /> }]} />
      ) : tab === 'due' ? (
        <DataTable label="Money due" rows={aging.rows} empty="No posted invoices yet." cols={[{ label: 'Invoice', cell: (r) => r.invoice_number }, { label: 'Client', cell: (r) => client(r.client_id)?.name || 'Not set' }, { label: 'Billed', right: true, cell: (r) => rupees(r.net_receivable) }, { label: 'Received', right: true, cell: (r) => rupees(r.received_amount) }, { label: 'Balance', right: true, cell: (r) => <b>{rupees(r.balance_due)}</b> }, { label: 'Retention held', right: true, cell: (r) => rupees(r.retention_due) }, { label: 'Due', cell: (r) => showDate(r.due_date) }, { label: 'Status', cell: (r) => (num(r.balance_due) <= 0.5 ? <StatusBadge status="paid" /> : num(r.days_overdue) > 0 ? <StatusBadge status={`${r.days_overdue} days late`} variant="danger" /> : <StatusBadge status="Not due yet" variant="info" />) }]} />
      ) : (
        <DataTable label="Receipts" rows={receipts.rows} empty="No money recorded yet." cols={[{ label: 'Date', cell: (r) => showDate(r.receipt_date) }, { label: 'Invoice', cell: (r) => invoices.rows.find((i) => i.id === r.invoice_id)?.invoice_number || '–' }, { label: 'For', cell: (r) => (r.receipt_type === 'retention' ? 'Retention release' : 'Invoice payment') }, { label: 'Mode', cell: (r) => r.payment_mode }, { label: 'Reference', cell: (r) => r.reference_no || '–' }, { label: 'Amount', right: true, cell: (r) => <b>{rupees(r.amount)}</b> }]} />
      )}

      {open && (
        <Drawer title={open.invoice_number} sub={<StatusBadge status={open.status} />} onClose={() => setOpen(null)} footer={<>
          <button type="button" className={s.btn} onClick={() => print(open)}><Printer size={16} aria-hidden /> Print or PDF</button>
          {me.write && [...(NEXT[open.status] || [])].reverse().filter(([k]) => !(k === 'approved' && open.created_by === me.authId)).map(([k, label]) => <button key={k} type="button" disabled={busy} className={`${s.btn} ${['cancelled', 'reversed'].includes(k) ? s.danger : k === NEXT[open.status][0][0] ? s.main : ''}`} onClick={() => void move(open, k, label)}>{label}</button>)}
        </>}>
          {open.status === 'submitted' && open.created_by === me.authId && <Note>You raised this invoice, so another person must approve it.</Note>}
          <Facts items={[['Client', client(open.client_id)?.name], ['Project', project?.name], ['Raised on', showDate(open.created_at)], ['Due date', showDate(open.due_date)], ['Value of work', rupees(open.gross_amount, 2)], [`Retention (${num(open.retention_pct)}%)`, rupees(open.retention_amount, 2)], [open.is_interstate ? 'IGST' : 'CGST + SGST', `${rupees(open.gst_amount, 2)} at ${num(open.gst_rate)}%`], ['To receive', rupees(open.net_receivable, 2)]]} />
        </Drawer>
      )}
      {invoice && a && (
        <Drawer title="New invoice" sub={<span className={s.muted}>{project?.name}</span>} onClose={() => setInvoice(null)} footer={<><button type="button" className={s.btn} onClick={() => setInvoice(null)}>Cancel</button><button type="button" className={`${s.btn} ${s.main}`} disabled={busy} onClick={() => void handleGenerateInvoice()}>{busy ? 'Saving…' : 'Save as draft'}</button></>}>
          <div className={s.form}>
            <Field label="Client"><select value={invoice.client_id} onChange={(e) => setInvoice({ ...invoice, client_id: e.target.value })}><option value="">Choose a client</option>{clients.rows.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            <Field label="Invoice number"><input value={invoice.invoice_number} onChange={(e) => setInvoice({ ...invoice, invoice_number: e.target.value })} /></Field>
            <Field label="Type of bill"><select value={invoice.billing_type} onChange={(e) => setInvoice({ ...invoice, billing_type: e.target.value })}>{KINDS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Field>
            <Field label="Due date"><input type="date" value={invoice.due_date} onChange={(e) => setInvoice({ ...invoice, due_date: e.target.value })} /></Field>
            <Field label="Value of work done (₹)" hint="Certified value for this bill, before GST" wide><input type="number" min="0" step="0.01" inputMode="decimal" value={invoice.gross_amount} onChange={(e) => setInvoice({ ...invoice, gross_amount: e.target.value })} /></Field>
            <Field label="Retention %"><input type="number" min="0" max="100" step="0.01" value={invoice.retention_pct} onChange={(e) => setInvoice({ ...invoice, retention_pct: e.target.value })} /></Field>
            <Field label="GST %"><input type="number" min="0" max="28" step="0.01" value={invoice.gst_rate} onChange={(e) => setInvoice({ ...invoice, gst_rate: e.target.value })} /></Field>
            <Field label="Place of supply" wide><select value={invoice.is_interstate} onChange={(e) => setInvoice({ ...invoice, is_interstate: e.target.value })}><option value="false">Same state (CGST + SGST)</option><option value="true">Other state (IGST)</option></select></Field>
          </div>
          <div className={s.panel}><Facts items={[['Retention', rupees(a.retentionAmount, 2)], ['Taxable value', rupees(a.taxable, 2)], ['GST', rupees(a.tax.totalGst, 2)], ['To receive', rupees(a.tax.netPayable, 2)]]} /></div>
        </Drawer>
      )}
      {receipt && (
        <Drawer title="Record money received" sub={<span className={s.muted}>{project?.name}</span>} onClose={() => setReceipt(null)} footer={<><button type="button" className={s.btn} onClick={() => setReceipt(null)}>Cancel</button><button type="button" className={`${s.btn} ${s.main}`} disabled={busy} onClick={() => void handleRecordReceipt()}>{busy ? 'Saving…' : 'Save receipt'}</button></>}>
          <div className={s.form}>
            <Field label="Invoice" wide><select value={receipt.invoice_id} onChange={(e) => { const r = posted.find((x) => x.invoice_id === e.target.value); setReceipt({ ...receipt, invoice_id: e.target.value, amount: num(r?.balance_due) }); }}>{posted.map((r) => <option key={r.invoice_id} value={r.invoice_id}>{r.invoice_number}: {rupees(r.balance_due)} due</option>)}</select></Field>
            <Field label="Received for"><select value={receipt.receipt_type} onChange={(e) => { const r = posted.find((x) => x.invoice_id === receipt.invoice_id); setReceipt({ ...receipt, receipt_type: e.target.value, amount: num(e.target.value === 'retention' ? r?.retention_due : r?.balance_due) }); }}><option value="payment">Invoice payment</option><option value="retention">Retention release</option></select></Field>
            <Field label="Amount (₹)"><input type="number" min="0" step="0.01" inputMode="decimal" value={receipt.amount} onChange={(e) => setReceipt({ ...receipt, amount: e.target.value })} /></Field>
            <Field label="Date received"><input type="date" max={todayLocal()} value={receipt.receipt_date} onChange={(e) => setReceipt({ ...receipt, receipt_date: e.target.value })} /></Field>
            <Field label="Payment mode"><select value={receipt.payment_mode} onChange={(e) => setReceipt({ ...receipt, payment_mode: e.target.value })}>{MODES.map((x) => <option key={x}>{x}</option>)}</select></Field>
            <Field label="UTR or cheque number" wide><input value={receipt.reference_no} onChange={(e) => setReceipt({ ...receipt, reference_no: e.target.value })} /></Field>
          </div>
        </Drawer>
      )}
    </div>
  );
}
