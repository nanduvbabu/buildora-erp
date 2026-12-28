import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { normRole } from '@/lib/utils/roles';

/** An error whose message is safe to show, with the HTTP status to send. */
export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }

export interface Caller { authId: string; appUserId: string; role: string; name: string; email: string; employeeId: string | null; authHeader: string }

const url = () => process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const opts = { auth: { autoRefreshToken: false, persistSession: false } };

/** Full-access client. Create it only after the caller has been checked. */
export function serviceClient(): SupabaseClient {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url() || !key) throw new HttpError(500, 'User management is not set up on this server yet. Ask your administrator.');
  return createClient(url(), key, opts);
}

/** Works out who is calling from their session token. Nothing in the request body is trusted for this. */
export async function requireUser(req: Request): Promise<Caller> {
  const authHeader = req.headers.get('authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) throw new HttpError(401, 'Please sign in again.');
  const db = createClient(url(), process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '', { ...opts, global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, 'Your session has ended. Please sign in again.');
  const { data: me } = await db.from('app_users').select('id, role, status, email, employee_id, employees(name)').eq('auth_id', data.user.id).maybeSingle();
  if (!me || (me.status || 'Active') !== 'Active') throw new HttpError(403, 'Your account is not active.');
  const emp = (Array.isArray(me.employees) ? me.employees[0] : me.employees) as { name?: string } | null;
  return { authId: data.user.id, appUserId: me.id, role: normRole(me.role), name: emp?.name || me.email, email: me.email, employeeId: me.employee_id, authHeader: `Bearer ${token}` };
}

export async function requireAdmin(req: Request): Promise<Caller> {
  const me = await requireUser(req);
  if (!['SUPER_ADMIN', 'ADMIN'].includes(me.role)) throw new HttpError(403, 'Only an administrator can do this.');
  return me;
}

export function failure(e: unknown, where: string) {
  if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
  console.error(`${where}:`, e);
  return Response.json({ error: (e as Error)?.message || 'Something went wrong.' }, { status: 400 });
}
