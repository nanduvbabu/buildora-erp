// Describes each data-entry module: fields, columns, status flow and checks. ModulePage turns a description into a working page.
import { list, insertRows, type Row } from './data';
import { certificate, lineTotals, n, overReceipt, r2, stockBalance, threeWayMatch, today, type StockRow } from './calc';

export type FieldType = 'text' | 'textarea' | 'number' | 'money' | 'date' | 'datetime' | 'select' | 'ref';
export interface Field {
  key: string; label: string; type: FieldType; required?: boolean; options?: (string | [string, string])[]; default?: string | number | (() => string);
  ref?: { table: string; label: (r: Row) => string; order?: string; byProject?: boolean; eq?: Record<string, string> };
  min?: number; max?: number; pattern?: 'email' | 'phone' | 'gstin'; help?: string; suggest?: string[]; wide?: boolean;
}
export interface Column { key: string; label: string; kind?: 'money' | 'qty' | 'date' | 'datetime' | 'status' | 'ref' | 'text'; ref?: string; get?: (r: Row, look: Lookup) => unknown }
export type Lookup = (table: string, id: unknown) => Row | undefined;
export interface Ctx { projectId: string; userId: string | null; look: Lookup }
export interface Lines {
  table: string; fk: string; title: string; fields: Field[]; optional?: boolean; /** Lines come only from the chosen parent; people edit quantities or remove lines. */ fixed?: boolean;
  /** Extra stored columns worked out from a typed line. */
  compute?: (l: Row) => Row; total?: (l: Row) => number;
  /** Fill lines from a chosen parent, e.g. an order. */
  from?: { field: string; load: (id: string) => Promise<Row[]> };
}
export interface ModuleDef {
  id: string; title: string; one: string; about: string; table: string; company?: boolean; order?: string; asc?: boolean;
  fields: Field[]; columns: Column[]; lines?: Lines; number?: { field: string; prefix: string };
  /** 'doc' = draft, submitted, approved, posted. Otherwise the allowed moves from each status. */
  flow?: 'doc' | { field: string; moves: Record<string, [string, string][]>; stamp?: Record<string, Row> };
  postNote?: string; editable?: boolean; search?: string[];
  /** Menu key that decides who may add, change and delete. */ perm?: string; /** Offer Delete. */ remove?: boolean; /** The table has no created_by column. */ plain?: boolean;
  /** A company-wide list whose rows belong to a project: adds a project filter. */ projectKey?: string; filters?: string[];
  compute?: (v: Row, lines: Row[]) => Row; check?: (v: Row, lines: Row[], ctx: Ctx) => Promise<string[]> | string[];
  before?: (row: Row, next: string, ctx: Ctx) => Promise<string[]>; after?: (row: Row, next: string, ctx: Ctx) => Promise<void>;
  kpis?: (rows: Row[], look: Lookup) => { label: string; value: string | number; money?: boolean; tone?: 'positive' | 'negative' }[];
  share?: (row: Row, lines: Row[], look: Lookup) => string; empty: string;
}

const UNITS = ['cum', 'sqm', 'rmt', 'MT', 'kg', 'bags', 'nos', 'litre', 'hours', 'days', 'lump sum'];
const code: Field = { key: 'cost_code_id', label: 'Cost code', type: 'ref', required: true, ref: { table: 'cost_codes', label: (r) => `${r.code} ${r.name}`, order: 'code', eq: { is_active: 'true' } } };
const vendor: Field = { key: 'vendor_id', label: 'Vendor', type: 'ref', required: true, ref: { table: 'vendors', label: (r) => r.name, order: 'name' } };
const contract: Field = { key: 'subcontract_id', label: 'Subcontract', type: 'ref', required: true, ref: { table: 'subcontracts', label: (r) => `${r.contract_number} ${r.title}`, order: 'contract_number', byProject: true } };
const gst: Field = { key: 'gst_rate', label: 'GST %', type: 'number', default: 18, min: 0, max: 28 };
const supply: Field = { key: 'is_interstate', label: 'Supply', type: 'select', options: [['false', 'Same state (CGST + SGST)'], ['true', 'Other state (IGST)']], default: 'false' };
const sum = (r: Row[], k: string) => r2(r.reduce((s, x) => s + n(x[k]), 0));
const live = (r: Row[]) => r.filter((x) => !['cancelled', 'reversed'].includes(x.status));
const waiting = (rows: Row[]) => ({ label: 'Waiting for approval', value: rows.filter((r) => r.status === 'submitted').length });
const taxSplit = (inter: boolean, base: number, tax: number) => { const rate = base ? r2(tax / base * 100) : 0; const half = r2(tax / 2); return inter ? { is_interstate: true, igst_rate: rate, igst_amount: tax } : { is_interstate: false, cgst_rate: r2(rate / 2), cgst_amount: half, sgst_rate: r2(rate / 2), sgst_amount: r2(tax - half) }; };
const priced = (rateKey: string) => ({ compute: (l: Row) => { const t = lineTotals(n(l.quantity), n(l[rateKey]), n(l.gst_rate)); return { gst_amount: t.gst, line_total: t.total }; }, total: (l: Row) => lineTotals(n(l.quantity), n(l[rateKey]), n(l.gst_rate)).total });
const noFuture = (k: string, what: string) => (v: Row) => (v[k] > today() ? [`${what} cannot be in the future`] : []);

async function orderState(poId: string) {
  const [lines, grns, bills] = await Promise.all([list({ table: 'po_items', eq: { po_id: poId } }), list({ table: 'goods_receipts', eq: { po_id: poId } }), list({ table: 'vendor_bills', eq: { po_id: poId } })]);
  const ok = new Set(grns.filter((g) => g.status === 'posted').map((g) => g.id));
  const got = grns.length ? await list({ table: 'grn_items', eq: { project_id: grns[0].project_id } }) : [];
  const received = got.filter((g) => ok.has(g.grn_id)).map((g) => ({ po_item_id: g.po_item_id, quantity: n(g.quantity_received) }));
  return { lines, bills, received };
}
const postedOrder: Field = { key: 'po_id', label: 'Order', type: 'ref', required: true, ref: { table: 'po_headers', label: (r) => r.po_number, order: 'created_at', byProject: true, eq: { status: 'posted' } }, help: 'Only posted orders are listed.' };

export const MODULES: Record<string, ModuleDef> = {
  requests: {
    id: 'requests', title: 'Purchase requests', one: 'request', about: 'Site asks for material. An approved request can become an order.', table: 'purchase_requisitions', number: { field: 'pr_number', prefix: 'PR' }, flow: 'doc', postNote: 'ready to order',
    fields: [{ key: 'is_emergency', label: 'Urgency', type: 'select', options: [['false', 'Normal'], ['true', 'Emergency']], default: 'false' }],
    lines: { table: 'pr_items', fk: 'pr_id', title: 'Items needed', fields: [{ key: 'description', label: 'Item', type: 'text', required: true }, code, { key: 'unit', label: 'Unit', type: 'text', required: true, suggest: UNITS }, { key: 'quantity', label: 'Quantity', type: 'number', required: true, min: 0.001 }, { key: 'estimated_rate', label: 'Expected rate', type: 'money', min: 0 }, gst], ...priced('estimated_rate') },
    compute: (_v, l) => ({ total_amount: r2(l.reduce((s, x) => s + priced('estimated_rate').total(x), 0)) }),
    columns: [{ key: 'pr_number', label: 'Request' }, { key: 'created_at', label: 'Raised', kind: 'date' }, { key: 'is_emergency', label: 'Urgency', get: (r) => (r.is_emergency ? 'Emergency' : 'Normal') }, { key: 'total_amount', label: 'Expected value', kind: 'money' }, { key: 'status', label: 'Status', kind: 'status' }],
    kpis: (r) => [waiting(r), { label: 'Emergency, still open', value: live(r).filter((x) => x.is_emergency && x.status !== 'posted').length, tone: 'negative' }, { label: 'Expected value', value: sum(live(r), 'total_amount'), money: true }], empty: 'No requests yet. Raise one when the site needs material.',
  },
  orders: {
    id: 'orders', title: 'Orders', one: 'order', about: 'Posting an order adds it to Committed in Cost vs Budget.', table: 'po_headers', number: { field: 'po_number', prefix: 'CPO' }, flow: 'doc', postNote: 'adds to committed cost',
    fields: [vendor, { key: 'pr_id', label: 'From request', type: 'ref', ref: { table: 'purchase_requisitions', label: (r) => r.pr_number, order: 'created_at', byProject: true, eq: { status: 'posted' } }, help: 'Optional. Fills in the items.' }, supply],
    lines: { table: 'po_items', fk: 'po_id', title: 'Items ordered', fields: [{ key: 'description', label: 'Item', type: 'text', required: true }, code, { key: 'unit', label: 'Unit', type: 'text', required: true, suggest: UNITS }, { key: 'quantity', label: 'Quantity', type: 'number', required: true, min: 0.001 }, { key: 'unit_rate', label: 'Rate', type: 'money', required: true, min: 0 }, gst], ...priced('unit_rate'),
      from: { field: 'pr_id', load: async (id) => (await list({ table: 'pr_items', eq: { pr_id: id } })).map((x) => ({ description: x.description, cost_code_id: x.cost_code_id, unit: x.unit, quantity: x.quantity, unit_rate: x.estimated_rate, gst_rate: x.gst_rate })) } },
    compute: (v, l) => { const t = l.map((x) => lineTotals(n(x.quantity), n(x.unit_rate), n(x.gst_rate))); const base = r2(t.reduce((s, x) => s + x.base, 0)), tax = r2(t.reduce((s, x) => s + x.gst, 0)); return { subtotal: base, gst_amount: tax, total_amount: r2(base + tax), ...taxSplit(v.is_interstate === true, base, tax) }; },
    columns: [{ key: 'po_number', label: 'Order' }, { key: 'vendor_id', label: 'Vendor', kind: 'ref', ref: 'vendors' }, { key: 'created_at', label: 'Date', kind: 'date' }, { key: 'total_amount', label: 'Total', kind: 'money' }, { key: 'status', label: 'Status', kind: 'status' }],
    kpis: (r) => [waiting(r), { label: 'Posted orders', value: r.filter((x) => x.status === 'posted').length }, { label: 'Committed', value: sum(r.filter((x) => x.status === 'posted'), 'total_amount'), money: true }], empty: 'No orders yet. Create one from an approved request or from scratch.',
    before: async (row, next) => { if (next !== 'reversed') return []; const s = await orderState(row.id); return [...(s.received.length ? ['Goods were already received on this order'] : []), ...(live(s.bills).length ? ['A vendor bill is linked to this order'] : [])]; },
  },
  receipts: {
    id: 'receipts', title: 'Goods received', one: 'receipt', about: 'Record what actually arrived. Posting adds it to the first store of the project.', table: 'goods_receipts', number: { field: 'grn_number', prefix: 'GRN' }, flow: 'doc', postNote: 'adds to stock',
    fields: [postedOrder, { key: 'received_date', label: 'Received on', type: 'date', required: true, default: today }],
    lines: { table: 'grn_items', fk: 'grn_id', title: 'What arrived', fixed: true, fields: [{ key: 'po_item_id', label: 'Order item', type: 'ref', required: true, ref: { table: 'po_items', label: (r) => `${r.description} (${n(r.quantity)} ${r.unit})`, byProject: true } }, { key: 'quantity_received', label: 'Quantity received', type: 'number', required: true, min: 0.001 }],
      from: { field: 'po_id', load: async (id) => { const s = await orderState(id); return s.lines.map((l) => ({ po_item_id: l.id, cost_code_id: l.cost_code_id, quantity_received: r2(Math.max(0, n(l.quantity) - s.received.filter((g) => g.po_item_id === l.id).reduce((a, g) => a + g.quantity, 0))) })).filter((l) => l.quantity_received > 0); } } },
    check: async (v, l) => { const s = await orderState(v.po_id); return [...noFuture('received_date', 'Received date')(v), ...overReceipt(s.lines as { id: string; quantity: number; description: string }[], s.received, l.map((x) => ({ po_item_id: x.po_item_id, quantity: n(x.quantity_received) })))]; },
    before: async (row, next, ctx) => { if (next !== 'posted') return []; const [s, mine, stores] = await Promise.all([orderState(row.po_id), list({ table: 'grn_items', eq: { grn_id: row.id } }), list({ table: 'stores', eq: { project_id: ctx.projectId || row.project_id } })]); return [...(stores.length ? [] : ['This project has no store yet. Add one in Site stores and stock, or the goods will not reach stock']), ...overReceipt(s.lines as { id: string; quantity: number; description: string }[], s.received, mine.map((x) => ({ po_item_id: x.po_item_id, quantity: n(x.quantity_received) })))]; },
    columns: [{ key: 'grn_number', label: 'Receipt' }, { key: 'po_id', label: 'Order', kind: 'ref', ref: 'po_headers' }, { key: 'received_date', label: 'Received', kind: 'date' }, { key: 'status', label: 'Status', kind: 'status' }],
    kpis: (r) => [waiting(r), { label: 'Posted to stock', value: r.filter((x) => x.status === 'posted').length }], empty: 'Nothing received yet. Post an order first, then record deliveries here.',
  },
  bills: {
    id: 'bills', title: 'Vendor bills', one: 'bill', about: 'A bill can only be submitted when it agrees with the order and the goods received.', table: 'vendor_bills', flow: 'doc', postNote: 'adds to actual cost',
    fields: [postedOrder, { key: 'bill_number', label: 'Vendor’s bill number', type: 'text', required: true }, { key: 'subtotal', label: 'Amount before GST', type: 'money', required: true, min: 0.01 }, { key: 'gst_amount', label: 'GST amount', type: 'money', required: true, min: 0, default: 0 }, supply, { key: 'tds_rate', label: 'TDS %', type: 'number', default: 0, min: 0, max: 20, help: 'Confirm the rate with your accountant.' }],
    compute: (v) => ({ total_amount: r2(n(v.subtotal) + n(v.gst_amount)), tds_amount: r2(n(v.subtotal) * n(v.tds_rate) / 100), ...taxSplit(v.is_interstate === true, n(v.subtotal), n(v.gst_amount)) }),
    before: async (row, next, ctx) => { if (!['submitted', 'posted'].includes(next)) return []; const s = await orderState(row.po_id); const others = s.bills.filter((b) => b.id !== row.id && ['submitted', 'approved', 'posted'].includes(b.status)); return threeWayMatch({ poLines: s.lines.map((l) => ({ id: l.id, quantity: n(l.quantity), unit_rate: n(l.unit_rate), gst_rate: n(l.gst_rate) })), received: s.received, billedBefore: sum(others, 'total_amount'), poTotal: n(ctx.look('po_headers', row.po_id)?.total_amount ?? s.lines.reduce((a, l) => a + n(l.line_total), 0)), bill: n(row.total_amount) }).reasons; },
    columns: [{ key: 'bill_number', label: 'Bill' }, { key: 'po_id', label: 'Order', kind: 'ref', ref: 'po_headers' }, { key: 'total_amount', label: 'Total', kind: 'money' }, { key: 'tds_amount', label: 'TDS', kind: 'money' }, { key: 'payment_status', label: 'Payment', kind: 'status' }, { key: 'status', label: 'Status', kind: 'status' }],
    kpis: (r) => [waiting(r), { label: 'Posted, unpaid', value: r2(sum(r.filter((x) => x.status === 'posted' && x.payment_status !== 'paid'), 'total_amount') - sum(r.filter((x) => x.status === 'posted' && x.payment_status !== 'paid'), 'tds_amount')), money: true, tone: 'negative' }], empty: 'No vendor bills yet.',
  },
  quotes: {
    id: 'quotes', title: 'Quotes received', one: 'quote', about: 'Enter each vendor’s price for the same package and item, then open Compare.', table: 'vendor_quotes', editable: true,
    fields: [{ key: 'package_name', label: 'Package', type: 'text', required: true, help: 'Use the same name for quotes you want compared.' }, { key: 'item', label: 'Item', type: 'text', required: true }, vendor, { key: 'unit', label: 'Unit', type: 'text', required: true, suggest: UNITS }, { key: 'quantity', label: 'Quantity', type: 'number', required: true, min: 0.001 }, { key: 'unit_rate', label: 'Rate before GST', type: 'money', required: true, min: 0.01 }, gst, { key: 'freight', label: 'Freight, total', type: 'money', default: 0, min: 0 }, { key: 'delivery_days', label: 'Delivery in days', type: 'number', default: 0, min: 0 }, { key: 'remarks', label: 'Remarks', type: 'textarea' }],
    flow: { field: 'status', moves: { received: [['selected', 'Select vendor'], ['rejected', 'Reject']], selected: [['received', 'Undo selection']], rejected: [['received', 'Restore']] } },
    columns: [{ key: 'package_name', label: 'Package' }, { key: 'item', label: 'Item' }, { key: 'vendor_id', label: 'Vendor', kind: 'ref', ref: 'vendors' }, { key: 'unit_rate', label: 'Rate', kind: 'money' }, { key: 'delivery_days', label: 'Days', kind: 'qty' }, { key: 'status', label: 'Status', kind: 'status' }], empty: 'No quotes yet.',
  },
  subcontracts: {
    id: 'subcontracts', title: 'Subcontracts', one: 'subcontract', about: 'The agreement each measurement and payment belongs to.', table: 'subcontracts', number: { field: 'contract_number', prefix: 'SC' }, flow: 'doc', postNote: 'locks the agreement',
    fields: [{ key: 'title', label: 'Work covered', type: 'text', required: true, wide: true }, { key: 'contractor_id', label: 'Contractor', type: 'ref', required: true, ref: { table: 'contractors', label: (r) => r.name, order: 'name' } }, { key: 'contract_value', label: 'Contract value', type: 'money', required: true, min: 0.01 }, { key: 'retention_pct', label: 'Retention %', type: 'number', default: 5, min: 0, max: 100 }],
    columns: [{ key: 'contract_number', label: 'Contract' }, { key: 'title', label: 'Work' }, { key: 'contractor_id', label: 'Contractor', kind: 'ref', ref: 'contractors' }, { key: 'contract_value', label: 'Value', kind: 'money' }, { key: 'status', label: 'Status', kind: 'status' }],
    kpis: (r) => [waiting(r), { label: 'Contract value', value: sum(live(r), 'contract_value'), money: true }], empty: 'No subcontracts yet.',
  },
  measurements: {
    id: 'measurements', title: 'Measurement book', one: 'measurement', about: 'Quantities measured on site and agreed with the contractor.', table: 'measurement_sheets', number: { field: 'sheet_number', prefix: 'MB' }, flow: 'doc', postNote: 'ready to certify',
    fields: [contract, code, { key: 'unit', label: 'Unit', type: 'text', required: true, suggest: UNITS }, { key: 'measured_qty', label: 'Measured quantity', type: 'number', required: true, min: 0.001 }, { key: 'unit_rate', label: 'Agreed rate', type: 'money', required: true, min: 0 }],
    compute: (v) => ({ amount: r2(n(v.measured_qty) * n(v.unit_rate)) }),
    columns: [{ key: 'sheet_number', label: 'Sheet' }, { key: 'subcontract_id', label: 'Contract', kind: 'ref', ref: 'subcontracts' }, { key: 'measured_qty', label: 'Quantity', kind: 'qty', get: (r) => `${n(r.measured_qty)} ${r.unit}` }, { key: 'amount', label: 'Amount', kind: 'money' }, { key: 'status', label: 'Status', kind: 'status' }],
    kpis: (r) => [waiting(r), { label: 'Measured value', value: sum(live(r), 'amount'), money: true }], empty: 'Nothing measured yet.',
  },
  certificates: {
    id: 'certificates', title: 'Payment certificates', one: 'certificate', about: 'What to pay the contractor after retention, GST and TDS.', table: 'payment_certificates', number: { field: 'cert_number', prefix: 'IPC' }, flow: 'doc', postNote: 'adds to actual cost',
    fields: [contract, { key: 'gross_amount', label: 'Work value to certify', type: 'money', required: true, min: 0.01, help: 'Cannot be more than posted measurements not yet certified.' }, { ...gst }, supply, { key: 'tds_rate', label: 'TDS %', type: 'number', default: 2, min: 0, max: 20, help: 'Confirm the rate with your accountant.' }],
    check: async (v) => { const [ms, cs] = await Promise.all([list({ table: 'measurement_sheets', eq: { subcontract_id: v.subcontract_id } }), list({ table: 'payment_certificates', eq: { subcontract_id: v.subcontract_id } })]); const left = r2(sum(ms.filter((m) => m.status === 'posted'), 'amount') - sum(live(cs), 'gross_amount')); return n(v.gross_amount) > left + 1 ? [`Only ${left.toLocaleString('en-IN')} of posted measurement is left to certify`] : []; },
    compute: (v) => certificate({ gross: n(v.gross_amount), retentionPct: n(v._retention_pct ?? 5), gstRate: n(v.gst_rate), tdsRate: n(v.tds_rate), interstate: v.is_interstate === true }),
    columns: [{ key: 'cert_number', label: 'Certificate' }, { key: 'subcontract_id', label: 'Contract', kind: 'ref', ref: 'subcontracts' }, { key: 'gross_amount', label: 'Work value', kind: 'money' }, { key: 'retention_amount', label: 'Retention', kind: 'money' }, { key: 'net_payable', label: 'Pay now', kind: 'money' }, { key: 'status', label: 'Status', kind: 'status' }],
    kpis: (r) => [waiting(r), { label: 'Certified', value: sum(live(r), 'gross_amount'), money: true }, { label: 'Retention held', value: sum(r.filter((x) => x.status === 'posted'), 'retention_amount'), money: true }], empty: 'No certificates yet.',
  },
  variations: {
    id: 'variations', title: 'Variations', one: 'variation', about: 'Changes to agreed work, approved before the work is done.', table: 'variations', number: { field: 'variation_number', prefix: 'VO' }, flow: 'doc', postNote: 'accepted',
    fields: [{ ...contract, required: false, help: 'Leave empty for a client change.' }, { key: 'amount', label: 'Amount (minus for a saving)', type: 'money', required: true }, { key: 'description', label: 'What changed and why', type: 'textarea', required: true }],
    columns: [{ key: 'variation_number', label: 'Variation' }, { key: 'description', label: 'Change' }, { key: 'subcontract_id', label: 'Contract', kind: 'ref', ref: 'subcontracts' }, { key: 'amount', label: 'Amount', kind: 'money' }, { key: 'status', label: 'Status', kind: 'status' }],
    kpis: (r) => [waiting(r), { label: 'Accepted', value: sum(r.filter((x) => x.status === 'posted'), 'amount'), money: true }, { label: 'Not yet agreed', value: sum(live(r).filter((x) => x.status !== 'posted'), 'amount'), money: true, tone: 'negative' }], empty: 'No variations yet.',
  },
  diary: {
    id: 'diary', title: 'Site diary', one: 'diary entry', about: 'One entry per day, with quantities completed.', table: 'daily_site_reports', order: 'report_date', flow: 'doc', postNote: 'counts as progress',
    fields: [{ key: 'report_date', label: 'Date', type: 'date', required: true, default: today }, { key: 'weather', label: 'Weather', type: 'select', options: ['Sunny', 'Cloudy', 'Rain', 'Heavy rain', 'Windy'], default: 'Sunny' }, { key: 'summary', label: 'What happened today', type: 'textarea', required: true }],
    lines: { table: 'site_report_progress', fk: 'site_report_id', title: 'Quantity completed today', optional: true, fields: [{ key: 'boq_item_id', label: 'BOQ item', type: 'ref', required: true, ref: { table: 'boq_items', label: (r) => `${r.item_code} ${r.description} (${n(r.quantity)} ${r.unit})`, order: 'item_code', byProject: true } }, { key: 'quantity_done', label: 'Done today', type: 'number', required: true, min: 0.001 }, { key: 'remarks', label: 'Remarks', type: 'text' }] },
    check: async (v, lines, ctx) => { const same = (await list({ table: 'daily_site_reports', eq: { project_id: ctx.projectId, report_date: v.report_date } })).filter((x) => !['cancelled', 'reversed'].includes(x.status)); return [...noFuture('report_date', 'Diary date')(v), ...(same.length ? ['This project already has an entry for that day'] : []), ...lines.flatMap((l) => { const b = ctx.look('boq_items', l.boq_item_id); return b && n(l.quantity_done) > n(b.quantity) ? [`${b.item_code}: ${l.quantity_done} is more than the whole BOQ quantity`] : []; })]; },
    columns: [{ key: 'report_date', label: 'Date', kind: 'date' }, { key: 'weather', label: 'Weather' }, { key: 'summary', label: 'Summary' }, { key: 'status', label: 'Status', kind: 'status' }],
    kpis: (r) => [waiting(r), { label: 'Entries this month', value: r.filter((x) => x.report_date?.slice(0, 7) === today().slice(0, 7)).length }],
    share: (r, lines, look) => [`*${look('projects', r.project_id)?.name || 'Site'}: ${r.report_date}*`, `Weather: ${r.weather || '-'}`, r.summary, ...lines.map((l) => { const b = look('boq_items', l.boq_item_id); return `• ${b?.description || 'Work'}: ${n(l.quantity_done)} ${b?.unit || ''}`; })].join('\n'), empty: 'No diary entries yet. Start with today.',
  },
  snags: {
    id: 'snags', title: 'Snag list', one: 'snag', about: 'A second person verifies before a snag is closed.', table: 'snag_items', editable: true,
    fields: [{ key: 'location', label: 'Location', type: 'text', required: true, help: 'For example: Level 4, flat 402, kitchen' }, { key: 'description', label: 'Defect', type: 'textarea', required: true }],
    flow: { field: 'status', moves: { open: [['resolved', 'Mark resolved']], resolved: [['verified', 'Verify and close'], ['open', 'Reopen']], verified: [] } },
    columns: [{ key: 'location', label: 'Location' }, { key: 'description', label: 'Defect' }, { key: 'created_at', label: 'Raised', kind: 'date' }, { key: 'status', label: 'Status', kind: 'status' }],
    kpis: (r) => [{ label: 'Open', value: r.filter((x) => x.status === 'open').length, tone: 'negative' }, { label: 'To verify', value: r.filter((x) => x.status === 'resolved').length }, { label: 'Closed', value: r.filter((x) => x.status === 'verified').length, tone: 'positive' }], empty: 'No snags. Add defects as you walk the site.',
  },
  inspections: {
    id: 'inspections', title: 'Inspections', one: 'inspection', about: 'Checks before the next stage of work is allowed.', table: 'quality_inspections', editable: true, order: 'inspection_date',
    fields: [{ key: 'title', label: 'What is inspected', type: 'text', required: true, wide: true }, { key: 'inspection_date', label: 'Date', type: 'date', required: true, default: today }, { key: 'remarks', label: 'Remarks', type: 'textarea' }],
    flow: { field: 'result', moves: { pending: [['pass', 'Pass'], ['fail', 'Fail']], fail: [['pending', 'Inspect again']], pass: [] } },
    columns: [{ key: 'title', label: 'Inspection' }, { key: 'inspection_date', label: 'Date', kind: 'date' }, { key: 'remarks', label: 'Remarks' }, { key: 'result', label: 'Result', kind: 'status' }],
    kpis: (r) => { const done = r.filter((x) => x.result !== 'pending'); return [{ label: 'Pending', value: r.length - done.length }, { label: 'Passed', value: done.length ? `${Math.round(done.filter((x) => x.result === 'pass').length / done.length * 100)}%` : 'No results' }, { label: 'Failed', value: done.filter((x) => x.result === 'fail').length, tone: 'negative' }]; }, empty: 'No inspections yet.',
  },
  ncrs: {
    id: 'ncrs', title: 'NCRs', one: 'NCR', about: 'Work that does not meet the specification. Also listed on Planning & NCR.', table: 'ncr_reports', number: { field: 'ncr_number', prefix: 'NCR' }, editable: true,
    fields: [{ key: 'severity', label: 'Severity', type: 'select', options: ['low', 'medium', 'high', 'critical'], default: 'medium' }, { key: 'description', label: 'What is wrong', type: 'textarea', required: true }],
    flow: { field: 'status', moves: { open: [['in_progress', 'Start correction'], ['closed', 'Close']], in_progress: [['closed', 'Close']], closed: [['open', 'Reopen']] } },
    columns: [{ key: 'ncr_number', label: 'NCR' }, { key: 'description', label: 'Problem' }, { key: 'severity', label: 'Severity', kind: 'status' }, { key: 'created_at', label: 'Raised', kind: 'date' }, { key: 'status', label: 'Status', kind: 'status' }],
    kpis: (r) => [{ label: 'Open', value: r.filter((x) => x.status !== 'closed').length }, { label: 'High or critical, open', value: r.filter((x) => x.status !== 'closed' && ['high', 'critical'].includes(x.severity)).length, tone: 'negative' }], empty: 'No NCRs yet.',
  },
  milestones: {
    id: 'milestones', title: 'Milestones', one: 'milestone', about: 'Dates promised to the client. Also listed on Planning & NCR.', table: 'project_milestones', order: 'target_date', asc: true, editable: true,
    fields: [{ key: 'title', label: 'Milestone', type: 'text', required: true, wide: true }, { key: 'target_date', label: 'Target date', type: 'date', required: true }, { key: 'actual_date', label: 'Finished on', type: 'date' }],
    check: (v) => noFuture('actual_date', 'Finish date')(v),
    flow: { field: 'status', moves: { pending: [['achieved', 'Mark achieved'], ['delayed', 'Mark delayed']], delayed: [['achieved', 'Mark achieved']], achieved: [['pending', 'Undo']] } },
    columns: [{ key: 'title', label: 'Milestone' }, { key: 'target_date', label: 'Target', kind: 'date' }, { key: 'actual_date', label: 'Finished', kind: 'date' }, { key: 'status', label: 'Status', kind: 'status' }],
    kpis: (r) => [{ label: 'Achieved', value: `${r.filter((x) => x.status === 'achieved').length} of ${r.length}` }, { label: 'Past target', value: r.filter((x) => x.status !== 'achieved' && x.target_date < today()).length, tone: 'negative' }], empty: 'No milestones yet.',
  },
  observations: {
    id: 'observations', title: 'Observations', one: 'observation', about: 'Unsafe acts and conditions, recorded before anyone is hurt.', table: 'safety_observations', order: 'observed_date', editable: true,
    fields: [{ key: 'category', label: 'Category', type: 'select', options: ['Working at height', 'Scaffolding', 'Electrical', 'Excavation', 'Lifting', 'Fire', 'PPE', 'Housekeeping', 'Good practice'], default: 'Working at height' }, { key: 'observed_date', label: 'Seen on', type: 'date', required: true, default: today }, { key: 'description', label: 'What you saw', type: 'textarea', required: true }],
    check: (v) => noFuture('observed_date', 'Date')(v), flow: { field: 'status', moves: { open: [['closed', 'Close']], closed: [['open', 'Reopen']] } },
    columns: [{ key: 'category', label: 'Category' }, { key: 'description', label: 'Observation' }, { key: 'observed_date', label: 'Seen', kind: 'date' }, { key: 'status', label: 'Status', kind: 'status' }],
    kpis: (r) => [{ label: 'Open', value: r.filter((x) => x.status === 'open').length, tone: 'negative' }, { label: 'This month', value: r.filter((x) => x.observed_date?.slice(0, 7) === today().slice(0, 7)).length }], empty: 'No observations yet.',
  },
  talks: {
    id: 'talks', title: 'Toolbox talks', one: 'talk', about: 'Short safety talks before work starts.', table: 'toolbox_talks', order: 'talk_date',
    fields: [{ key: 'topic', label: 'Topic', type: 'text', required: true, wide: true }, { key: 'talk_date', label: 'Date', type: 'date', required: true, default: today }, { key: 'attendees_count', label: 'People present', type: 'number', required: true, min: 1 }], check: (v) => noFuture('talk_date', 'Date')(v),
    columns: [{ key: 'topic', label: 'Topic' }, { key: 'talk_date', label: 'Date', kind: 'date' }, { key: 'attendees_count', label: 'People', kind: 'qty' }],
    kpis: (r) => [{ label: 'Talks this month', value: r.filter((x) => x.talk_date?.slice(0, 7) === today().slice(0, 7)).length }, { label: 'People reached', value: sum(r, 'attendees_count') }], empty: 'No talks recorded yet.',
  },
  permits: {
    id: 'permits', title: 'Permits to work', one: 'permit', about: 'Dangerous work needs a permit that ends at a set time.', table: 'work_permits', number: { field: 'permit_number', prefix: 'PTW' },
    fields: [{ key: 'permit_type', label: 'Type of work', type: 'select', options: ['Hot work', 'Working at height', 'Confined space', 'Excavation', 'Electrical', 'Lifting'], default: 'Hot work' }, { key: 'valid_from', label: 'From', type: 'datetime', required: true }, { key: 'valid_to', label: 'Until', type: 'datetime', required: true }],
    check: (v) => (new Date(v.valid_to) <= new Date(v.valid_from) ? ['The end must be after the start'] : (new Date(v.valid_to).getTime() - new Date(v.valid_from).getTime() > 7 * 864e5 ? ['A permit cannot run longer than 7 days'] : [])),
    flow: { field: 'status', moves: { active: [['expired', 'Close permit'], ['revoked', 'Stop work (revoke)']], expired: [], revoked: [] } },
    columns: [{ key: 'permit_number', label: 'Permit' }, { key: 'permit_type', label: 'Work' }, { key: 'valid_from', label: 'From', kind: 'datetime' }, { key: 'valid_to', label: 'Until', kind: 'datetime' }, { key: 'status', label: 'Status', kind: 'status', get: (r) => (r.status === 'active' && new Date(r.valid_to) < new Date() ? 'overdue' : r.status) }],
    kpis: (r) => [{ label: 'Active now', value: r.filter((x) => x.status === 'active' && new Date(x.valid_to) >= new Date()).length }, { label: 'Past end time, not closed', value: r.filter((x) => x.status === 'active' && new Date(x.valid_to) < new Date()).length, tone: 'negative' }], empty: 'No permits yet.',
  },
  rfis: {
    id: 'rfis', title: 'RFIs', one: 'RFI', about: 'Questions to the consultant or client.', table: 'rfis', number: { field: 'rfi_number', prefix: 'RFI' }, editable: true,
    fields: [{ key: 'subject', label: 'Subject', type: 'text', required: true, wide: true }, { key: 'asked_to', label: 'Who must answer', type: 'text', required: true }, { key: 'due_date', label: 'Answer needed by', type: 'date', required: true }, { key: 'question', label: 'Question', type: 'textarea', required: true }, { key: 'cost_impact', label: 'Cost effect', type: 'select', options: [['unknown', 'Not known'], ['none', 'None'], ['yes', 'Yes']], default: 'unknown' }, { key: 'time_impact_days', label: 'Delay in days', type: 'number', default: 0, min: 0 }, { key: 'answer', label: 'Answer', type: 'textarea' }],
    flow: { field: 'status', moves: { open: [['answered', 'Mark answered']], answered: [['closed', 'Close'], ['open', 'Ask again']], closed: [] }, stamp: { answered: { answered_on: 'today' } } },
    before: async (r, next) => (next === 'answered' && !r.answer ? ['Write the answer first (Edit)'] : []),
    columns: [{ key: 'rfi_number', label: 'RFI' }, { key: 'subject', label: 'Subject' }, { key: 'asked_to', label: 'With' }, { key: 'due_date', label: 'Due', kind: 'date' }, { key: 'status', label: 'Status', kind: 'status', get: (r) => (r.status === 'open' && r.due_date < today() ? 'overdue' : r.status) }],
    kpis: (r) => [{ label: 'Open', value: r.filter((x) => x.status === 'open').length }, { label: 'Overdue', value: r.filter((x) => x.status === 'open' && x.due_date < today()).length, tone: 'negative' }, { label: 'With a cost effect', value: r.filter((x) => x.cost_impact === 'yes').length }], empty: 'No RFIs yet.',
  },
  submittals: {
    id: 'submittals', title: 'Submittals', one: 'submittal', about: 'Samples and shop drawings that need approval before use.', table: 'submittals', number: { field: 'submittal_number', prefix: 'SUB' }, editable: true,
    fields: [{ key: 'title', label: 'Item', type: 'text', required: true, wide: true }, { key: 'submittal_type', label: 'Type', type: 'select', options: ['Material sample', 'Shop drawing', 'Test report', 'Method statement'], default: 'Material sample' }, { key: 'revision', label: 'Revision', type: 'number', default: 0, min: 0 }, { key: 'reviewer', label: 'Reviewer', type: 'text', required: true }, { key: 'due_date', label: 'Reply needed by', type: 'date', required: true }, { key: 'remarks', label: 'Remarks', type: 'textarea' }],
    flow: { field: 'status', moves: { draft: [['submitted', 'Send for review']], submitted: [['approved', 'Approved'], ['approved_as_noted', 'Approved as noted'], ['revise', 'Revise and resend'], ['rejected', 'Rejected']], revise: [['submitted', 'Resend']], approved: [], approved_as_noted: [], rejected: [] } },
    columns: [{ key: 'submittal_number', label: 'Number' }, { key: 'title', label: 'Item' }, { key: 'revision', label: 'Rev', kind: 'qty' }, { key: 'reviewer', label: 'With' }, { key: 'due_date', label: 'Due', kind: 'date' }, { key: 'status', label: 'Status', kind: 'status' }],
    kpis: (r) => [{ label: 'With reviewer', value: r.filter((x) => x.status === 'submitted').length }, { label: 'Late replies', value: r.filter((x) => x.status === 'submitted' && x.due_date < today()).length, tone: 'negative' }], empty: 'No submittals yet.',
  },
  drawings: {
    id: 'drawings', title: 'Drawing register', one: 'drawing', about: 'Adding a new revision marks the older ones superseded.', table: 'drawings', order: 'issued_on',
    fields: [{ key: 'drawing_number', label: 'Drawing number', type: 'text', required: true }, { key: 'revision', label: 'Revision', type: 'text', required: true, default: 'R0' }, { key: 'title', label: 'Title', type: 'text', required: true, wide: true }, { key: 'discipline', label: 'Discipline', type: 'select', options: ['Architectural', 'Structural', 'Electrical', 'Plumbing', 'HVAC', 'Site'], default: 'Architectural' }, { key: 'issued_on', label: 'Issued on', type: 'date', required: true, default: today }, { key: 'file_link', label: 'Link to file', type: 'text', wide: true, help: 'Starts with https://' }],
    check: (v) => (v.file_link && !/^https:\/\//i.test(v.file_link) ? ['The link must start with https://'] : []),
    flow: { field: 'status', moves: { current: [['superseded', 'Mark superseded']], superseded: [['current', 'Make current']] } },
    columns: [{ key: 'drawing_number', label: 'Number' }, { key: 'title', label: 'Title' }, { key: 'discipline', label: 'Discipline' }, { key: 'revision', label: 'Rev' }, { key: 'issued_on', label: 'Issued', kind: 'date' }, { key: 'status', label: 'Status', kind: 'status' }],
    kpis: (r) => [{ label: 'Current', value: r.filter((x) => x.status === 'current').length }, { label: 'Superseded', value: r.filter((x) => x.status === 'superseded').length }], empty: 'No drawings yet.',
  },
  stores: {
    id: 'stores', title: 'Stores', one: 'store', about: 'Places where material is kept on this project.', table: 'stores', editable: true, asc: true, order: 'name',
    fields: [{ key: 'name', label: 'Store name', type: 'text', required: true }, { key: 'location', label: 'Where it is', type: 'text' }], columns: [{ key: 'name', label: 'Store' }, { key: 'location', label: 'Location' }, { key: 'created_at', label: 'Added', kind: 'date' }], empty: 'No stores yet. Add one before receiving goods.',
  },
  issues: {
    id: 'issues', title: 'Stock movements', one: 'issue', about: 'Every receipt, issue and return. Issue material to the work that uses it.', table: 'stock_ledger',
    fields: [{ key: 'store_id', label: 'From store', type: 'ref', required: true, ref: { table: 'stores', label: (r) => r.name, order: 'name', byProject: true } }, { key: 'item_name', label: 'Item', type: 'text', required: true }, { key: 'unit', label: 'Unit', type: 'text', required: true, suggest: UNITS }, { key: 'quantity', label: 'Quantity to issue', type: 'number', required: true, min: 0.001 }, { ...code, label: 'Used for' }],
    check: async (v, _l, ctx) => { const b = stockBalance((await list({ table: 'stock_ledger', eq: { project_id: ctx.projectId, store_id: v.store_id } })) as unknown as StockRow[]).find((x) => x.item_name.toLowerCase() === String(v.item_name).trim().toLowerCase() && x.unit === v.unit); return !b ? ['This store has no such item in that unit. Check the spelling on the Balance tab'] : n(v.quantity) > b.balance ? [`Only ${b.balance} ${b.unit} in this store`] : []; },
    compute: (v) => ({ tx_type: 'issue', quantity: -Math.abs(n(v.quantity)) }),
    columns: [{ key: 'created_at', label: 'When', kind: 'datetime' }, { key: 'item_name', label: 'Item' }, { key: 'store_id', label: 'Store', kind: 'ref', ref: 'stores' }, { key: 'tx_type', label: 'Type' }, { key: 'quantity', label: 'Quantity', kind: 'qty', get: (r) => `${n(r.quantity) > 0 ? '+' : ''}${n(r.quantity)} ${r.unit}` }, { key: 'cost_code_id', label: 'Used for', kind: 'ref', ref: 'cost_codes' }], empty: 'No stock movements yet.',
  },
  transfers: {
    id: 'transfers', title: 'Transfers', one: 'transfer', about: 'Move material between stores. Posting moves the stock.', table: 'stock_transfers', flow: 'doc', postNote: 'moves the stock',
    fields: [{ key: 'from_store_id', label: 'From', type: 'ref', required: true, ref: { table: 'stores', label: (r) => r.name, order: 'name', byProject: true } }, { key: 'to_store_id', label: 'To', type: 'ref', required: true, ref: { table: 'stores', label: (r) => r.name, order: 'name', byProject: true } }, { key: 'item_name', label: 'Item', type: 'text', required: true }, { key: 'unit', label: 'Unit', type: 'text', required: true, suggest: UNITS }, { key: 'quantity', label: 'Quantity', type: 'number', required: true, min: 0.001 }],
    check: (v) => (v.from_store_id === v.to_store_id ? ['Choose two different stores'] : []),
    before: async (r, next) => { if (next === 'reversed') return ['Make a transfer in the other direction instead']; if (next !== 'posted') return []; const b = stockBalance((await list({ table: 'stock_ledger', eq: { project_id: r.project_id, store_id: r.from_store_id } })) as unknown as StockRow[]).find((x) => x.item_name.toLowerCase() === r.item_name.trim().toLowerCase() && x.unit === r.unit); return !b || b.balance < n(r.quantity) ? [`Only ${b?.balance ?? 0} ${r.unit} in the sending store`] : []; },
    after: async (r, next, ctx) => { if (next !== 'posted') return; const base = { project_id: r.project_id, item_name: r.item_name, unit: r.unit, reference_id: r.id, created_by: ctx.userId }; await insertRows('stock_ledger', [{ ...base, store_id: r.from_store_id, tx_type: 'issue', quantity: -n(r.quantity) }, { ...base, store_id: r.to_store_id, tx_type: 'receipt', quantity: n(r.quantity) }]); },
    columns: [{ key: 'item_name', label: 'Item' }, { key: 'quantity', label: 'Quantity', kind: 'qty', get: (r) => `${n(r.quantity)} ${r.unit}` }, { key: 'from_store_id', label: 'From', kind: 'ref', ref: 'stores' }, { key: 'to_store_id', label: 'To', kind: 'ref', ref: 'stores' }, { key: 'status', label: 'Status', kind: 'status' }], empty: 'No transfers yet.',
  },
  usage: {
    id: 'usage', title: 'Hours used', one: 'usage entry', about: 'Hours each machine worked and what it cost.', table: 'equipment_usage', order: 'usage_date',
    fields: [{ key: 'equipment_id', label: 'Machine', type: 'ref', required: true, ref: { table: 'equipment', label: (r) => r.name, order: 'name' } }, { key: 'usage_date', label: 'Date', type: 'date', required: true, default: today }, { key: 'hours_used', label: 'Hours', type: 'number', required: true, min: 0.1, max: 24 }, { key: 'hourly_rate', label: 'Rate per hour', type: 'money', required: true, min: 0 }, { ...code, required: false }],
    check: (v) => noFuture('usage_date', 'Date')(v), compute: (v) => ({ total_cost: r2(n(v.hours_used) * n(v.hourly_rate)) }),
    columns: [{ key: 'usage_date', label: 'Date', kind: 'date' }, { key: 'equipment_id', label: 'Machine', kind: 'ref', ref: 'equipment' }, { key: 'hours_used', label: 'Hours', kind: 'qty' }, { key: 'total_cost', label: 'Cost', kind: 'money' }, { key: 'cost_code_id', label: 'Used for', kind: 'ref', ref: 'cost_codes' }],
    kpis: (r) => [{ label: 'Hours', value: sum(r, 'hours_used') }, { label: 'Cost', value: sum(r, 'total_cost'), money: true }, { label: 'Cost per hour', value: sum(r, 'hours_used') ? r2(sum(r, 'total_cost') / sum(r, 'hours_used')) : 0, money: true }], empty: 'No hours logged yet.',
  },
  upkeep: {
    id: 'upkeep', title: 'Maintenance history', one: 'maintenance entry', about: 'Service and repairs with cost.', table: 'equipment_maintenance', order: 'maintenance_date',
    fields: [{ key: 'equipment_id', label: 'Machine', type: 'ref', required: true, ref: { table: 'equipment', label: (r) => r.name, order: 'name' } }, { key: 'maintenance_date', label: 'Date', type: 'date', required: true, default: today }, { key: 'cost', label: 'Cost', type: 'money', default: 0, min: 0 }, { key: 'description', label: 'Work done', type: 'textarea', required: true }], check: (v) => noFuture('maintenance_date', 'Date')(v),
    columns: [{ key: 'maintenance_date', label: 'Date', kind: 'date' }, { key: 'equipment_id', label: 'Machine', kind: 'ref', ref: 'equipment' }, { key: 'description', label: 'Work done' }, { key: 'cost', label: 'Cost', kind: 'money' }],
    kpis: (r) => [{ label: 'Entries', value: r.length }, { label: 'Spent on upkeep', value: sum(r, 'cost'), money: true }], empty: 'No maintenance recorded yet.',
  },
  labour: {
    id: 'labour', title: 'Labour cost', one: 'labour entry', about: 'Hours by person and cost code. Cost is monthly salary ÷ 26 days ÷ 8 hours.', table: 'labor_allocations', order: 'work_date',
    fields: [{ key: 'employee_id', label: 'Person', type: 'ref', required: true, ref: { table: 'employees', label: (r) => `${r.name} (${r.role})`, order: 'name', eq: { status: 'Active' } } }, code, { key: 'work_date', label: 'Date', type: 'date', required: true, default: today }, { key: 'hours', label: 'Hours', type: 'number', required: true, min: 0.5, max: 16, default: 8 }],
    check: async (v) => { const day = await list({ table: 'labor_allocations', eq: { employee_id: v.employee_id, work_date: v.work_date } }); const t = sum(day, 'hours') + n(v.hours); return [...noFuture('work_date', 'Date')(v), ...(t > 16 ? [`This person would have ${t} hours on one day`] : [])]; },
    compute: (v) => ({ allocated_cost: r2(n(v._salary) / 26 / 8 * n(v.hours)) }),
    columns: [{ key: 'work_date', label: 'Date', kind: 'date' }, { key: 'employee_id', label: 'Person', kind: 'ref', ref: 'employees' }, { key: 'cost_code_id', label: 'Work', kind: 'ref', ref: 'cost_codes' }, { key: 'hours', label: 'Hours', kind: 'qty' }, { key: 'allocated_cost', label: 'Cost', kind: 'money' }],
    kpis: (r) => [{ label: 'Hours', value: sum(r, 'hours') }, { label: 'Labour cost', value: sum(r, 'allocated_cost'), money: true }, { label: 'People', value: new Set(r.map((x) => x.employee_id)).size }], empty: 'No labour hours yet.',
  },
};

/** Tabs shown for each feature. Entries not found in MODULES are special pages. */
export const TABS: Record<string, [string, string][]> = {
  'cost-codes': [['cost-codes', 'Cost codes']], procure: [['requests', 'Requests'], ['orders', 'Orders'], ['receipts', 'Goods received'], ['bills', 'Vendor bills']], quotes: [['quotes', 'Quotes'], ['compare', 'Compare']],
  contracts: [['subcontracts', 'Subcontracts'], ['measurements', 'Measurement book'], ['certificates', 'Payment certificates'], ['variations', 'Variations']], 'cash-flow': [['cash-flow', 'Forecast']], 'earned-value': [['earned-value', 'Earned value']],
  'site-diary': [['diary', 'Diary'], ['progress', 'Progress against BOQ']], snags: [['snags', 'Snags']], quality: [['inspections', 'Inspections'], ['ncrs', 'NCRs']], schedule: [['board', 'Schedule board'], ['milestones', 'Milestones']],
  'safety-plus': [['observations', 'Observations'], ['talks', 'Toolbox talks'], ['permits', 'Permits to work']], rfis: [['rfis', 'RFIs']], submittals: [['submittals', 'Submittals']], drawings: [['drawings', 'Drawings']],
  stores: [['balance', 'Balance'], ['issues', 'Movements'], ['transfers', 'Transfers'], ['stores', 'Stores']], plant: [['usage', 'Hours used'], ['upkeep', 'Maintenance']], labour: [['labour', 'Labour']],
  tower: [['tower', 'Control tower']], alerts: [['alerts', 'Alerts']], compliance: [['compliance', 'Statutory calendar']], team: [['team', 'Project team']], 'audit-trail': [['audit-trail', 'Audit trail']],
};
