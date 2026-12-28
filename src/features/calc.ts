// Pure calculations used by the optional features. No database access, so every rule can be tested.
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
/** Local calendar date as YYYY-MM-DD. toISOString() would give yesterday before 05:30 in India. */
export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const today = () => ymd(new Date());
const parse = (s: string) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s: string, days: number) => { const d = parse(s); d.setDate(d.getDate() + days); return ymd(d); };
export const daysBetween = (a: string, b: string) => Math.round((Date.UTC(...ymdParts(b)) - Date.UTC(...ymdParts(a))) / 864e5);
const ymdParts = (s: string): [number, number, number] => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return [y, m - 1, d]; };

export function lineTotals(qty: number, rate: number, gstRate: number) { const base = r2(qty * rate); const gst = r2(base * gstRate / 100); return { base, gst, total: r2(base + gst) }; }

/** Next free number such as PO-2026-004, looking at every number already used. */
export function nextNumber(prefix: string, used: string[], year = new Date().getFullYear()) {
  const head = `${prefix}-${year}-`;
  const max = used.filter((u) => u?.startsWith(head)).reduce((m, u) => Math.max(m, parseInt(u.slice(head.length), 10) || 0), 0);
  return head + String(max + 1).padStart(3, '0');
}

export interface GrnLine { po_item_id: string; quantity: number }
export function overReceipt(ordered: { id: string; quantity: number; description?: string }[], already: GrnLine[], now: GrnLine[]) {
  const problems: string[] = [];
  for (const l of now) {
    const o = ordered.find((x) => x.id === l.po_item_id); if (!o) { problems.push('A line does not belong to this order'); continue; }
    const left = r2(n(o.quantity) - already.filter((a) => a.po_item_id === l.po_item_id).reduce((s, a) => s + n(a.quantity), 0));
    if (l.quantity > left) problems.push(`${o.description || 'Item'}: ${l.quantity} received, only ${Math.max(0, left)} left on the order`);
  }
  return problems;
}

export interface MatchInput { poLines: { id: string; quantity: number; unit_rate: number; gst_rate: number }[]; received: GrnLine[]; billedBefore: number; poTotal: number; bill: number }
/** Order, goods received and bill must agree. Rs 1 tolerance for rounding. */
export function threeWayMatch({ poLines, received, billedBefore, poTotal, bill }: MatchInput) {
  const reasons: string[] = [];
  const receivedValue = r2(poLines.reduce((s, l) => s + lineTotals(received.filter((g) => g.po_item_id === l.id).reduce((q, g) => q + n(g.quantity), 0), n(l.unit_rate), n(l.gst_rate)).total, 0));
  if (receivedValue <= 0) reasons.push('No goods have been received on this order yet');
  else if (billedBefore + bill > receivedValue + 1) reasons.push(`Bill is more than the value of goods received (${receivedValue - billedBefore > 0 ? r2(receivedValue - billedBefore) : 0} left to bill)`);
  if (billedBefore + bill > poTotal + 1) reasons.push(`Bill takes the total above the order value (${r2(Math.max(0, poTotal - billedBefore))} left)`);
  return { ok: !reasons.length, reasons, receivedValue };
}

export interface CertInput { gross: number; retentionPct: number; gstRate: number; tdsRate: number; interstate: boolean }
export function certificate({ gross, retentionPct, gstRate, tdsRate, interstate }: CertInput) {
  const retention = r2(gross * retentionPct / 100); const taxable = r2(gross - retention); const gst = r2(taxable * gstRate / 100); const tds = r2(gross * tdsRate / 100);
  const half = r2(gst / 2);
  return { retention_amount: retention, gst_amount: gst, igst_amount: interstate ? gst : 0, igst_rate: interstate ? gstRate : 0, cgst_amount: interstate ? 0 : half, sgst_amount: interstate ? 0 : r2(gst - half), cgst_rate: interstate ? 0 : gstRate / 2, sgst_rate: interstate ? 0 : gstRate / 2, tds_amount: tds, net_payable: r2(taxable + gst - tds) };
}

export interface StockRow { store_id: string; item_name: string; unit: string; quantity: number; unit_rate?: number; tx_type?: string }
export function stockBalance(rows: StockRow[]) {
  const m = new Map<string, { store_id: string; item_name: string; unit: string; balance: number; value: number; inQty: number; inValue: number }>();
  for (const r of rows) {
    const k = `${r.store_id}|${r.item_name.trim().toLowerCase()}|${r.unit}`; const e = m.get(k) || { store_id: r.store_id, item_name: r.item_name, unit: r.unit, balance: 0, value: 0, inQty: 0, inValue: 0 };
    const q = n(r.quantity); e.balance = r2(e.balance + q); if (q > 0 && n(r.unit_rate) > 0) { e.inQty += q; e.inValue += q * n(r.unit_rate); }
    e.value = e.inQty ? r2(e.balance * (e.inValue / e.inQty)) : 0; m.set(k, e);
  }
  return [...m.values()].sort((a, b) => a.item_name.localeCompare(b.item_name));
}

export interface EvInput { budget: number; start?: string | null; end?: string | null; progressPct: number; actual: number; asOf?: string }
export function earnedValue({ budget, start, end, progressPct, actual, asOf = today() }: EvInput) {
  const total = start && end ? Math.max(1, daysBetween(start, end)) : 0;
  const plannedPct = total ? Math.min(100, Math.max(0, daysBetween(start!, asOf) / total * 100)) : null;
  const pv = plannedPct === null ? null : r2(budget * plannedPct / 100); const ev = r2(budget * progressPct / 100);
  const cpi = actual > 0 && ev > 0 ? r2(ev / actual) : null; const spi = pv ? r2(ev / pv) : null;
  // Final cost if the remaining work keeps today's cost performance.
  const eac = ev > 0 && actual > 0 ? r2(budget * actual / ev) : null;
  return { plannedPct: plannedPct === null ? null : r2(plannedPct), pv, ev, ac: actual, cpi, spi, eac, over: eac === null ? null : r2(eac - budget) };
}

export interface Flow { date: string; amount: number; label: string }
export function cashForecast({ opening, inflow, outflow, weeks = 13, from = today() }: { opening: number; inflow: Flow[]; outflow: Flow[]; weeks?: number; from?: string }) {
  const rows = Array.from({ length: weeks }, (_, i) => ({ start: addDays(from, i * 7), in: 0, out: 0, balance: 0, items: [] as (Flow & { dir: 'in' | 'out' })[] }));
  const put = (f: Flow, dir: 'in' | 'out') => { const w = Math.max(0, Math.floor(daysBetween(from, f.date) / 7)); if (w >= weeks) return; rows[w][dir] += f.amount; rows[w].items.push({ ...f, dir }); };
  inflow.forEach((f) => put(f, 'in')); outflow.forEach((f) => put(f, 'out'));
  let b = opening; for (const r of rows) { b = r.balance = r2(b + r.in - r.out); r.in = r2(r.in); r.out = r2(r.out); }
  return { rows, lowest: rows.reduce((a, r) => (r.balance < a.balance ? r : a), rows[0]), shortWeek: rows.findIndex((r) => r.balance < 0) };
}

export interface PayRules { basis: 'calendar' | 26; weeklyOff: number[]; pfPct: number; pfCeiling: number | null; esiPct: number; esiLimit: number; unmarkedIsAbsent: boolean }
export const INDIA_RULES: PayRules = { basis: 'calendar', weeklyOff: [0], pfPct: 12, pfCeiling: 15000, esiPct: 0.75, esiLimit: 21000, unmarkedIsAbsent: false };
export function paySlip(salary: number, marks: Record<string, string>, year: number, month: number, rules: PayRules, joined?: string | null) {
  const days = new Date(year, month, 0).getDate(); let absent = 0, half = 0, unmarked = 0, unpaidLeave = 0, paid = 0, notJoined = 0;
  for (let d = 1; d <= days; d++) {
    const date = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`; const s = marks[date]; const off = rules.weeklyOff.includes(new Date(year, month - 1, d).getDay());
    if (joined && date < joined.slice(0, 10)) { if (rules.basis === 'calendar' || !off) notJoined++; continue; }
    if (s === 'Absent') absent++; else if (s === 'Half Day') half++; else if (s === 'Unpaid Leave') unpaidLeave++;
    else if (!s && !off) { unmarked++; if (rules.unmarkedIsAbsent) absent++; } else paid++;
  }
  const base = rules.basis === 'calendar' ? days : 26; const lop = Math.min(base, absent + half * 0.5 + unpaidLeave + notJoined);
  const lopAmount = Math.round(salary * lop / base); const gross = salary - lopAmount;
  const pf = Math.round((rules.pfCeiling ? Math.min(gross, rules.pfCeiling) : gross) * rules.pfPct / 100);
  const esi = salary > 0 && salary <= rules.esiLimit ? Math.ceil(gross * rules.esiPct / 100) : 0;
  return { days, absent, half, unmarked, unpaidLeave, paid, notJoined, lop, lopAmount, gross, pf, esi, net: Math.max(0, gross - pf - esi) };
}

export interface Dep { predecessor_id: string; successor_id: string; lag_days?: number }
export function scheduleClashes(tasks: { id: string; title: string; due_date?: string | null; status?: string }[], deps: Dep[]) {
  const t = new Map(tasks.map((x) => [x.id, x])); const out: { from: string; to: string; days: number }[] = [];
  for (const d of deps) { const a = t.get(d.predecessor_id), b = t.get(d.successor_id); if (!a?.due_date || !b?.due_date || a.status === 'Completed') continue; const need = addDays(a.due_date, n(d.lag_days)); const gap = daysBetween(b.due_date, need); if (gap >= 0) out.push({ from: a.title, to: b.title, days: gap }); }
  return out;
}
export function createsLoop(deps: Dep[], from: string, to: string): boolean {
  const seen = new Set<string>(); const walk = (x: string): boolean => x === from || (!seen.has(x) && (seen.add(x), deps.filter((d) => d.predecessor_id === x).some((d) => walk(d.successor_id)))); return walk(to);
}

/** Usual due dates for monthly filers, in the month after the period. */
export function statutoryDates(year: number, month: number) {
  const next = month === 12 ? { y: year + 1, m: 1 } : { y: year, m: month + 1 }; const d = (day: number) => `${next.y}-${String(next.m).padStart(2, '0')}-${String(day).padStart(2, '0')}`; const p = `${year}-${String(month).padStart(2, '0')}`;
  return [
    { id: `${p}.tds`, name: 'TDS payment', due: month === 3 ? `${next.y}-04-30` : d(7) }, { id: `${p}.gstr1`, name: 'GSTR-1 (sales)', due: d(11) },
    { id: `${p}.pf`, name: 'PF payment and return', due: d(15) }, { id: `${p}.esi`, name: 'ESI payment', due: d(15) }, { id: `${p}.gstr3b`, name: 'GSTR-3B (summary and payment)', due: d(20) },
  ];
}

export function bestQuotes<T extends { id: string; package_name: string; item: string; quantity: number; unit_rate: number; gst_rate: number; freight: number; delivery_days: number }>(rows: T[]) {
  const g = new Map<string, (T & { landed: number })[]>();
  for (const r of rows) { const k = `${r.package_name}|${r.item}`.toLowerCase(); const landed = r2(n(r.unit_rate) + (n(r.quantity) > 0 ? n(r.freight) / n(r.quantity) : 0)); (g.get(k) || g.set(k, []).get(k)!).push({ ...r, landed }); }
  return [...g.values()].map((q) => { const s = [...q].sort((a, b) => a.landed - b.landed); const hi = s[s.length - 1]; return { package_name: s[0].package_name, item: s[0].item, quotes: s, best: s[0], fastest: [...q].sort((a, b) => n(a.delivery_days) - n(b.delivery_days))[0], saving: r2((hi.landed - s[0].landed) * n(s[0].quantity)) }; });
}
