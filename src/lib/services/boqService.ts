import { supabase } from '@/lib/supabase/client';
import { csvNumber } from '../utils/csvParse';

export interface BoqImportRow {
  item_code: string;
  description: string;
  unit: string;
  quantity: number;
  unit_rate: number;
  gst_rate: number;
  cost_code: string;
}

export interface BoqImportError {
  row: number;
  field: string;
  message: string;
}

export function validateBoqImportRows(rows: Partial<BoqImportRow>[]): {
  valid: BoqImportRow[];
  errors: BoqImportError[];
} {
  const valid: BoqImportRow[] = [];
  const errors: BoqImportError[] = [];

  rows.forEach((r, idx) => {
    const rowNum = idx + 1;
    if (!r.item_code?.trim()) errors.push({ row: rowNum, field: 'item_code', message: 'Item code is required' });
    if (!r.description?.trim()) errors.push({ row: rowNum, field: 'description', message: 'Description is required' });
    if (!r.unit?.trim()) errors.push({ row: rowNum, field: 'unit', message: 'Unit is required' });
    if (!r.cost_code?.trim() || !/^\d+\.\d+\.\d+$/.test(r.cost_code.trim())) {
      errors.push({ row: rowNum, field: 'cost_code', message: 'Cost code must be 3-level (e.g. 01.02.003)' });
    }
    if (typeof r.quantity !== 'number' || r.quantity <= 0) {
      errors.push({ row: rowNum, field: 'quantity', message: 'Quantity must be > 0' });
    }
    if (typeof r.unit_rate !== 'number' || r.unit_rate < 0) {
      errors.push({ row: rowNum, field: 'unit_rate', message: 'Unit rate must be >= 0' });
    }
    if (typeof r.gst_rate !== 'number' || r.gst_rate < 0 || r.gst_rate > 28) {
      errors.push({ row: rowNum, field: 'gst_rate', message: 'GST rate must be between 0 and 28' });
    }

    const rowHasError = errors.some((e) => e.row === rowNum);
    if (!rowHasError) {
      valid.push({
        item_code: r.item_code!.trim(),
        description: r.description!.trim(),
        unit: r.unit!.trim(),
        quantity: r.quantity!,
        unit_rate: r.unit_rate!,
        gst_rate: r.gst_rate!,
        cost_code: r.cost_code!.trim(),
      });
    }
  });

  return { valid, errors };
}

export function computeLineAmounts(quantity: number, unitRate: number, gstRate: number) {
  const base = Math.round(quantity * unitRate * 100) / 100;
  const gstAmount = Math.round(base * (gstRate / 100) * 100) / 100;
  const totalAmount = Math.round((base + gstAmount) * 100) / 100;
  return { base, gstAmount, totalAmount };
}

/** Makes the budget match this BOQ version exactly, in one database step. Lines from older versions are removed. */
/** Reads a BOQ file. Columns are found by their heading, or by position when there is none that matches. */
export function readBoqRows(table: string[][], codes: { id: string; code: string }[]) {
  const [head, ...body] = table; if (!head || !body.length) throw new Error('The file is empty.');
  const at = (name: string, i: number) => { const k = head.findIndex((h) => h.toLowerCase().replace(/[\s-]+/g, '_') === name); return k < 0 ? i : k; }; const num = (v: string, bad: number) => { const x = csvNumber(v); return Number.isNaN(x) ? bad : x; };
  const c = { code: at('item_code', 0), text: at('description', 1), unit: at('unit', 2), qty: at('quantity', 3), rate: at('unit_rate', 4), gst: at('gst_rate', 5), cost: at('cost_code', 6) };
  const { valid, errors } = validateBoqImportRows(body.map((r) => ({ item_code: r[c.code], description: r[c.text], unit: r[c.unit], quantity: num(r[c.qty], 0), unit_rate: num(r[c.rate], -1), gst_rate: num(r[c.gst], -1), cost_code: r[c.cost] })));
  body.forEach((r, i) => { const x = r[c.cost]; if (/^\d+\.\d+\.\d+$/.test(x || '') && !codes.some((k) => k.code === x)) errors.push({ row: i + 1, field: 'cost_code', message: `Cost code ${x} does not exist. Add it under Cost codes first` }); });
  return { valid, errors };
}
/** One request, so either every row is saved or none is. */
export async function saveBoqRows(projectId: string, versionId: string, rows: BoqImportRow[], codes: { id: string; code: string }[]) {
  const { error } = await supabase.from('boq_items').insert(rows.map((v) => { const a = computeLineAmounts(v.quantity, v.unit_rate, v.gst_rate); return { project_id: projectId, boq_version_id: versionId, cost_code_id: codes.find((c) => c.code === v.cost_code)!.id, item_code: v.item_code, description: v.description, unit: v.unit, quantity: v.quantity, unit_rate: v.unit_rate, gst_rate: v.gst_rate, gst_amount: a.gstAmount, total_amount: a.totalAmount, currency: 'INR' }; }));
  if (error) throw error;
}

export async function deriveBudgetFromBoq(projectId: string, boqVersionId: string) {
  const { error } = await supabase.rpc('derive_budget', { p_project: projectId, p_version: boqVersionId });
  if (error) throw error;
  const { data, error: readErr } = await supabase.from('budget_lines').select('*').eq('project_id', projectId);
  if (readErr) throw readErr;
  return data || [];
}
