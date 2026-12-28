'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { nextNumber } from './calc';

/* eslint-disable @typescript-eslint/no-explicit-any -- rows come from many tables described at run time */
export type Row = Record<string, any>;
export interface Query { table: string; select?: string; eq?: Record<string, string | null | undefined>; order?: string; asc?: boolean; limit?: number; skip?: boolean }

export class DbError extends Error { constructor(message: string, readonly code?: string) { super(message); } }

/** Turns database errors into something a site person can act on. */
export function plainError(e: { message: string; code?: string }): DbError {
  const m = e.message || ''; const say = (t: string) => new DbError(t, e.code);
  if (/Segregation of duties/i.test(m)) return say('You created this, so someone else must approve it.');
  if (/immutable/i.test(m)) return say('This is already posted and cannot be edited. Reverse it instead.');
  if (/Invalid transition|terminal status/i.test(m)) return say('Its status has changed since you opened it. Refresh and try again.');
  if (/row-level security|permission denied/i.test(m) || (e.code === '42501' && m.length > 140)) return say('You are not on this project’s team, or your role does not allow this.');
  if (e.code === '23505') return say('That number or name is already used.');
  if (e.code === '23503') return say('It is linked to another record that no longer exists.');
  if (e.code === '23514') return say('One of the values is not allowed here.');
  if (e.code === 'PGRST205' || e.code === '42P01') return say('This feature needs its database setup first. Ask your administrator to open Feature Hub.');
  if (/fetch|network/i.test(m)) return say('No connection. Your entry is still here; try again when you are online.');
  return say(m || 'Something went wrong.');
}

/** Tables whose rows have no id of their own, so they are not sorted by it. */
const NO_ID = ['company_settings', 'employee_pay', 'role_permissions'];
/** Reads all rows. The API gives at most 1,000 at a time, so a longer list is read in parts; a total over half a list would be wrong. */
export async function list(q: Query): Promise<Row[]> {
  const part = (from: number, size: number) => {
    let r = supabase.from(q.table).select(q.select || '*');
    for (const [k, v] of Object.entries(q.eq || {})) if (v) r = r.eq(k, v);
    if (q.order) r = r.order(q.order, { ascending: q.asc ?? false });
    if (!q.table.startsWith('v_') && !NO_ID.includes(q.table) && q.order !== 'id') r = r.order('id', { ascending: true });
    return r.range(from, from + size - 1);
  };
  const out: Row[] = []; const most = q.limit ?? 50000;
  while (out.length < most) { const size = Math.min(1000, most - out.length); const { data, error } = await part(out.length, size); if (error) throw plainError(error); out.push(...((data || []) as Row[])); if ((data || []).length < size) break; }
  return out;
}

export function useRows(q: Query) {
  const [state, setState] = useState<{ rows: Row[]; loading: boolean; error: string }>({ rows: [], loading: true, error: '' });
  const key = JSON.stringify(q); const latest = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++latest.current; const query = JSON.parse(key) as Query;
    if (query.skip) { setState({ rows: [], loading: false, error: '' }); return; }
    try { const rows = await list(query); if (mine === latest.current) setState({ rows, loading: false, error: '' }); }
    catch (e) { if (mine === latest.current) setState({ rows: [], loading: false, error: (e as Error).message }); }
  }, [key]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loading data for the current filter
  useEffect(() => { const n = latest; void reload(); return () => { n.current++; }; }, [reload]);
  return { ...state, reload };
}

export async function insertRow(table: string, row: Row): Promise<Row> {
  const { data, error } = await supabase.from(table).insert(row).select('*').single();
  if (error) throw plainError(error);
  return data as Row;
}
export async function insertRows(table: string, rows: Row[]) { if (!rows.length) return; const { error } = await supabase.from(table).insert(rows); if (error) throw plainError(error); }
/** Returns the record as saved: the database may hold it back for a second approver. */
export async function updateRow(table: string, id: string, patch: Row, onlyIf?: Row): Promise<Row> {
  let q = supabase.from(table).update(patch).eq('id', id); for (const [k, v] of Object.entries(onlyIf || {})) q = q.eq(k, v);
  const { data, error } = await q.select('*');
  if (error) throw plainError(error);
  if (!data?.length) throw new DbError('Nothing was changed. Someone may have updated it already, or your role does not allow this.');
  return data[0] as Row;
}

/** Creates a numbered record. If another person takes the number first, the next one is used. */
export async function insertNumbered(table: string, field: string, prefix: string, row: Row): Promise<Row> {
  const { data } = await supabase.from(table).select(field).like(field, `${prefix}-%`).limit(1000);
  const used = ((data || []) as Row[]).map((r) => r[field] as string);
  for (let i = 0; i < 25; i++) {
    const number = nextNumber(prefix, used);
    const r = await supabase.from(table).insert({ ...row, [field]: number }).select('*').single();
    if (!r.error) return r.data as Row;
    if (r.error.code !== '23505') throw plainError(r.error);
    used.push(number);
  }
  throw new DbError('Could not find a free number. Try again.');
}

export async function currentUserId() { const { data } = await supabase.auth.getSession(); return data.session?.user.id ?? null; }
