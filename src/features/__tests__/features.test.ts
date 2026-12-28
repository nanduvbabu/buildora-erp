import { describe, expect, it } from 'vitest';
import * as c from '../calc';
import { parseFlags } from '../flags';
import { CORE, FEATURES } from '../registry';
import { MODULES, TABS } from '../modules';
import { ledgerTotals, measuredPct, latestBoq } from '../pages/cost';
import { PAGES } from '../pages';

const month = (n: number, s: string, from = 1) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`2026-11-${String(i + from).padStart(2, '0')}`, s]));
const pay = (marks: Record<string, string>, salary = 30000, rules = {}, joined?: string) => c.paySlip(salary, marks, 2026, 11, { ...c.INDIA_RULES, pfPct: 0, esiPct: 0, ...rules }, joined);
describe('dates', () => {
  it('adds days across month and year ends', () => { expect(c.addDays('2026-12-31', 1)).toBe('2027-01-01'); expect(c.addDays('2028-02-28', 1)).toBe('2028-02-29'); });
  it('counts days both ways', () => { expect(c.daysBetween('2026-12-28', '2027-01-02')).toBe(5); expect(c.daysBetween('2027-01-02', '2026-12-28')).toBe(-5); });
  it('uses the local date, not the UTC date', () => { expect(c.ymd(new Date(2026, 11, 28, 0, 30))).toBe('2026-12-28'); });
});
describe('numbering', () => {
  it('starts at 001 each year', () => expect(c.nextNumber('PO', ['PO-2025-040'], 2026)).toBe('PO-2026-001'));
  it('continues after the highest, ignoring gaps and other prefixes', () => expect(c.nextNumber('PO', ['PO-2026-002', 'PO-2026-010', 'CPO-2026-099', 'PO-2026-x'], 2026)).toBe('PO-2026-011'));
});
describe('money', () => {
  it('rounds GST to paise', () => expect(c.lineTotals(3, 33.335, 18)).toEqual({ base: 100.01, gst: 18, total: 118.01 }));
  it('certificate inside the state', () => expect(c.certificate({ gross: 390000, retentionPct: 5, gstRate: 18, tdsRate: 2, interstate: false })).toMatchObject({ retention_amount: 19500, gst_amount: 66690, cgst_amount: 33345, sgst_amount: 33345, igst_amount: 0, tds_amount: 7800, net_payable: 429390 }));
  it('certificate outside the state uses IGST only', () => expect(c.certificate({ gross: 1000, retentionPct: 0, gstRate: 18, tdsRate: 0, interstate: true })).toMatchObject({ igst_amount: 180, cgst_amount: 0, sgst_amount: 0, net_payable: 1180 }));
  it('CGST and SGST always add up to the GST', () => { for (const g of [101.01, 333.33, 0.05, 99999.99]) { const x = c.certificate({ gross: g, retentionPct: 0, gstRate: 18, tdsRate: 0, interstate: false }); expect(c.r2(x.cgst_amount + x.sgst_amount)).toBe(x.gst_amount); } });
});
describe('three-way match', () => {
  const po = [{ id: 'a', quantity: 100, unit_rate: 390, gst_rate: 18 }]; const m = (q: number, bill: number, before = 0) => c.threeWayMatch({ poLines: po, received: q ? [{ po_item_id: 'a', quantity: q }] : [], billedBefore: before, poTotal: 46020, bill });
  it('stops a bill with nothing received', () => expect(m(0, 100).ok).toBe(false));
  it('allows a bill equal to goods received', () => expect(m(60, 27612).ok).toBe(true));
  it('stops a bill above goods received', () => expect(m(60, 27614).ok).toBe(false));
  it('counts earlier bills', () => { expect(m(100, 20000, 26020).ok).toBe(true); expect(m(100, 20002, 26020).ok).toBe(false); });
  it('allows one rupee for rounding', () => expect(m(60, 27613).ok).toBe(true));
});
describe('goods received', () => {
  const o = [{ id: 'a', quantity: 100, description: 'Cement' }];
  it('counts earlier deliveries', () => { expect(c.overReceipt(o, [{ po_item_id: 'a', quantity: 60 }], [{ po_item_id: 'a', quantity: 40 }])).toEqual([]); expect(c.overReceipt(o, [{ po_item_id: 'a', quantity: 60 }], [{ po_item_id: 'a', quantity: 41 }])[0]).toMatch(/only 40 left/); });
  it('rejects a line from another order', () => expect(c.overReceipt(o, [], [{ po_item_id: 'z', quantity: 1 }])).toHaveLength(1));
});
describe('stock', () => {
  it('nets receipts, issues and reversals per store and unit', () => { const b = c.stockBalance([{ store_id: 's', item_name: 'Cement', unit: 'bags', quantity: 60, unit_rate: 400 }, { store_id: 's', item_name: 'cement ', unit: 'bags', quantity: -20 }, { store_id: 't', item_name: 'Cement', unit: 'bags', quantity: 5 }]); expect(b).toHaveLength(2); expect(b.find((x) => x.store_id === 's')).toMatchObject({ balance: 40, value: 16000 }); });
});
describe('payroll checker', () => {
  it('full month is full pay, Sundays need no mark', () => { const all = month(30, 'Present'); for (const d of ['01', '08', '15', '22', '29']) delete all[`2026-11-${d}`]; expect(pay(all)).toMatchObject({ lop: 0, net: 30000, unmarked: 0 }); });
  it('counts the last day of the month', () => expect(pay({ ...month(29, 'Present'), '2026-11-30': 'Absent' })).toMatchObject({ absent: 1, net: 29000 }));
  it('two half days cost one day', () => expect(pay({ ...month(28, 'Present'), '2026-11-28': 'Half Day', '2026-11-30': 'Half Day', '2026-11-29': 'Week Off' })).toMatchObject({ lop: 1, net: 29000 }));
  it('holidays, site duty, home and paid leave are paid', () => expect(pay({ ...month(26, 'On Duty'), '2026-11-27': 'Holiday', '2026-11-28': 'Work From Home', '2026-11-30': 'Leave' }).net).toBe(30000));
  it('unpaid leave is not paid', () => expect(pay({ ...month(29, 'Present'), '2026-11-30': 'Unpaid Leave' }).lop).toBe(1));
  it('unmarked days are shown, and only deducted when asked', () => { expect(pay({}).unmarked).toBe(25); expect(pay({}).net).toBe(30000); expect(pay({}, 30000, { unmarkedIsAbsent: true }).lop).toBe(25); });
  it('starts from the joining date', () => expect(pay(month(30, 'Present'), 30000, {}, '2026-11-16')).toMatchObject({ notJoined: 15, net: 15000 }));
  it('26-day basis', () => expect(pay({ ...month(29, 'Present'), '2026-11-30': 'Absent' }, 26000, { basis: 26 }).net).toBe(25000));
  it('never pays below zero or deducts more days than the month', () => expect(pay(month(30, 'Absent'), 26000, { basis: 26 })).toMatchObject({ lop: 26, net: 0 }));
  it('ESI stops above the wage limit; PF uses the ceiling', () => { const a = c.paySlip(21000, month(30, 'Present'), 2026, 11, c.INDIA_RULES); expect(a).toMatchObject({ esi: 158, pf: 1800 }); expect(c.paySlip(21001, month(30, 'Present'), 2026, 11, c.INDIA_RULES).esi).toBe(0); });
  it('February in a leap year', () => expect(c.paySlip(29000, { '2028-02-29': 'Absent' }, 2028, 2, { ...c.INDIA_RULES, pfPct: 0, esiPct: 0 }).net).toBe(28000));
});
describe('earned value', () => {
  it('works out indices and final cost', () => expect(c.earnedValue({ budget: 1000, start: '2026-01-01', end: '2026-04-11', progressPct: 40, actual: 500, asOf: '2026-02-20' })).toMatchObject({ plannedPct: 50, pv: 500, ev: 400, spi: 0.8, cpi: 0.8, eac: 1250, over: 250 }));
  it('does not invent numbers without dates or cost', () => expect(c.earnedValue({ budget: 1000, progressPct: 0, actual: 0 })).toMatchObject({ pv: null, spi: null, cpi: null, eac: null }));
  it('reversals reduce the right side of the ledger', () => expect(ledgerTotals([{ entry_type: 'committed', amount: 100 }, { entry_type: 'reversal', amount: -100, source_table: 'po_headers', reverses: 'committed' }, { entry_type: 'actual', amount: 59, gst_amount: 9 }, { entry_type: 'reversal', amount: -20, source_table: 'vendor_bills', reverses: 'actual' }])).toEqual({ committed: 0, actual: 30 }));
  it('only posted diaries count, and never above the BOQ quantity', () => { const b = [{ id: 'x', quantity: 10, unit_rate: 100 }]; expect(measuredPct(b, [{ boq_item_id: 'x', site_report_id: 'r', quantity_done: 4 }, { boq_item_id: 'x', site_report_id: 'd', quantity_done: 4 }], [{ id: 'r', status: 'posted' }, { id: 'd', status: 'draft' }])).toBe(40); expect(measuredPct(b, [{ boq_item_id: 'x', site_report_id: 'r', quantity_done: 40 }], [{ id: 'r', status: 'posted' }])).toBe(100); });
  it('uses only the latest BOQ version', () => expect(latestBoq([{ project_id: 'p', boq_version_id: '1' }, { project_id: 'p', boq_version_id: '2' }], [{ id: '1', project_id: 'p', version_no: 1 }, { id: '2', project_id: 'p', version_no: 2 }])).toHaveLength(1));
});
describe('cash forecast', () => {
  const f = c.cashForecast({ from: '2026-12-28', opening: 100, inflow: [{ date: '2027-01-12', amount: 500, label: 'i' }], outflow: [{ date: '2027-01-05', amount: 300, label: 'o' }, { date: '2028-01-01', amount: 9, label: 'far' }] });
  it('finds the first short week and recovers', () => { expect(f.shortWeek).toBe(1); expect(f.lowest.balance).toBe(-200); expect(f.rows[2].balance).toBe(300); expect(f.rows[12].balance).toBe(300); });
  it('puts overdue items in this week', () => expect(c.cashForecast({ from: '2026-12-28', opening: 0, inflow: [{ date: '2026-01-01', amount: 5, label: '' }], outflow: [] }).rows[0].in).toBe(5));
});
describe('schedule', () => {
  const t = [{ id: 'a', title: 'A', due_date: '2026-12-10' }, { id: 'b', title: 'B', due_date: '2026-12-08' }];
  it('finds a clash', () => expect(c.scheduleClashes(t, [{ predecessor_id: 'a', successor_id: 'b' }])).toEqual([{ from: 'A', to: 'B', days: 2 }]));
  it('ignores finished work', () => expect(c.scheduleClashes([{ ...t[0], status: 'Completed' }, t[1]], [{ predecessor_id: 'a', successor_id: 'b' }])).toEqual([]));
  it('spots circles, near and far', () => { expect(c.createsLoop([{ predecessor_id: 'a', successor_id: 'b' }], 'b', 'a')).toBe(true); expect(c.createsLoop([{ predecessor_id: 'a', successor_id: 'b' }, { predecessor_id: 'b', successor_id: 'c' }], 'c', 'a')).toBe(true); expect(c.createsLoop([{ predecessor_id: 'a', successor_id: 'b' }], 'a', 'c')).toBe(false); });
});
describe('statutory dates', () => {
  it('December is due in January', () => expect(Object.fromEntries(c.statutoryDates(2026, 12).map((x) => [x.name.slice(0, 6), x.due]))).toMatchObject({ 'GSTR-1': '2027-01-11', 'GSTR-3': '2027-01-20' }));
  it('March TDS is due on 30 April', () => expect(c.statutoryDates(2026, 3).find((x) => x.name.startsWith('TDS'))!.due).toBe('2026-04-30'));
});
describe('quotes', () => { it('ranks by rate with freight', () => { const q = { package_name: 'P', item: 'I', quantity: 10, gst_rate: 18 }; const [g] = c.bestQuotes([{ ...q, id: '1', unit_rate: 100, freight: 200, delivery_days: 2 }, { ...q, id: '2', unit_rate: 110, freight: 0, delivery_days: 9 }]); expect(g.best.id).toBe('2'); expect(g.fastest.id).toBe('1'); expect(g.saving).toBe(100); }); });
describe('switches', () => {
  it('only the core pages are on by default, and unknown values stay off', () => { const core = [...CORE].sort(); expect([...parseFlags([]).on].sort()).toEqual(core); expect([...parseFlags([{ key: 'feature.tower', value: 'yes' }]).on].sort()).toEqual(core); expect(parseFlags([{ key: 'feature.tower', value: 'on' }]).on.has('tower')).toBe(true); });
  it('ids are unique and every feature with a page has working sections', () => { expect(new Set(FEATURES.map((f) => f.id)).size).toBe(FEATURES.length); for (const f of FEATURES.filter((x) => !x.noPage)) for (const [k] of TABS[f.id]) expect(MODULES[k] || PAGES[k], `${f.id}/${k}`).toBeTruthy(); for (const f of FEATURES) for (const n of f.needs || []) expect(FEATURES.some((x) => x.id === n)).toBe(true); });
});
