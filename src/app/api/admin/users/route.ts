import { HttpError, failure, requireAdmin, serviceClient, type Caller } from '@/lib/server/requireUser';
import { normRole } from '@/lib/utils/roles';
import { todayLocal } from '@/lib/utils/dates';

type Body = Record<string, string | boolean | undefined>;
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const WHERE = '/api/admin/users';

/** Only roles that exist can be given, and only a Super Admin can give or change Super Admin. */
async function resolveRole(db: ReturnType<typeof serviceClient>, me: Caller, body: Body) {
  const role = normRole(text(body.role_name) === 'Other' ? text(body.custom_role) : text(body.role_name) || text(body.role));
  if (!role) return null;
  if (role === 'SUPER_ADMIN' && me.role !== 'SUPER_ADMIN') throw new HttpError(403, 'Only a Super Admin can give the Super Admin role.');
  const { data, error } = await db.from('roles').select('id').eq('name', role).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(400, `There is no role called ${role}. Pick one from the list.`);
  return { role, role_id: data.id };
}
async function target(db: ReturnType<typeof serviceClient>, me: Caller, id: string) {
  if (!id) throw new HttpError(400, 'Pick a user first.');
  const { data, error } = await db.from('app_users').select('id, auth_id, role, employee_id').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, 'This user no longer exists.');
  if (normRole(data.role) === 'SUPER_ADMIN' && me.role !== 'SUPER_ADMIN') throw new HttpError(403, 'Only a Super Admin can change a Super Admin account.');
  return data;
}
/** Never leave the company without a Super Admin who can sign in. */
async function keepOneAdmin(db: ReturnType<typeof serviceClient>, id: string) {
  const { data, error } = await db.from('app_users').select('id, role, status');
  if (error) throw error;
  if (!(data || []).some((u) => u.id !== id && normRole(u.role) === 'SUPER_ADMIN' && u.status === 'Active')) throw new HttpError(400, 'This is the last active Super Admin. Give someone else that role first.');
}
const checkPassword = (p: string) => { if (p.length < 8) throw new HttpError(400, 'The password needs at least 8 characters.'); };

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    const { data, error } = await serviceClient().from('app_users').select('*, employees(*)').order('created_at', { ascending: false });
    if (error) throw error;
    return Response.json({ users: (data || []).map((u) => ({ ...u, employees: Array.isArray(u.employees) ? u.employees[0] || null : u.employees || null })) });
  } catch (e) { return failure(e, `GET ${WHERE}`); }
}

export async function POST(req: Request) {
  try {
    const me = await requireAdmin(req); const db = serviceClient(); const body = (await req.json()) as Body;
    const email = text(body.email).toLowerCase(), password = typeof body.password === 'string' ? body.password : '', name = text(body.name), title = text(body.new_emp_job_title);
    if (!/^\S+@\S+\.\S+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.');
    checkPassword(password);
    if (body.isNewEmployee && !name) throw new HttpError(400, 'Enter the person’s full name.');
    if (body.isNewEmployee && !title) throw new HttpError(400, 'Enter the person’s job title.');
    if (!body.isNewEmployee && !text(body.employee_id)) throw new HttpError(400, 'Pick the employee this login is for.');
    const role = (await resolveRole(db, me, body)) || (await resolveRole(db, me, { role: 'VIEWER' }));

    const { data: auth, error: authErr } = await db.auth.admin.createUser({ email, password, email_confirm: true });
    if (authErr) throw new HttpError(400, /already/i.test(authErr.message) ? 'A login with this email already exists.' : authErr.message);
    const undo: (() => Promise<unknown>)[] = [async () => db.auth.admin.deleteUser(auth.user.id)];
    try {
      let employeeId = text(body.employee_id) || null;
      if (body.isNewEmployee) {
        const { data, error } = await db.from('employees').insert([{ name, email, phone: text(body.new_emp_phone) || null, role: title, department: text(body.department) || null, status: 'Active', joining_date: todayLocal() }]).select('id').single();
        if (error) throw error;
        employeeId = data.id; undo.push(async () => db.from('employees').delete().eq('id', data.id));
      }
      const { data: user, error } = await db.from('app_users').insert([{ employee_id: employeeId, auth_id: auth.user.id, email, ...role, department: text(body.department) || null, status: text(body.status) || 'Active' }]).select().single();
      if (error) throw error;
      return Response.json({ success: true, user });
    } catch (e) { for (const u of undo.reverse()) await u().catch(() => {}); throw e; }
  } catch (e) { return failure(e, `POST ${WHERE}`); }
}

export async function PUT(req: Request) {
  try {
    const me = await requireAdmin(req); const db = serviceClient(); const body = (await req.json()) as Body;
    const row = await target(db, me, text(body.app_user_id)); const role = await resolveRole(db, me, body);
    const status = text(body.status), password = typeof body.password === 'string' ? body.password : '';
    if (normRole(row.role) === 'SUPER_ADMIN' && ((role && role.role !== 'SUPER_ADMIN') || (status && status !== 'Active'))) await keepOneAdmin(db, row.id);
    if (password) checkPassword(password);

    // Only the fields that were sent are changed.
    const user = { ...role, ...(body.department !== undefined && { department: text(body.department) || null }), ...(status && { status }) };
    if (Object.keys(user).length) { const { error } = await db.from('app_users').update(user).eq('id', row.id); if (error) throw error; }
    const emp = { ...(text(body.name) && { name: text(body.name) }), ...(text(body.new_emp_job_title) && { role: text(body.new_emp_job_title) }), ...(text(body.new_emp_phone) && { phone: text(body.new_emp_phone) }), ...(text(body.department) && { department: text(body.department) }) };
    if (row.employee_id && Object.keys(emp).length) { const { error } = await db.from('employees').update(emp).eq('id', row.employee_id); if (error) throw error; }
    if (password) {
      if (!row.auth_id) throw new HttpError(400, 'This user has no login yet, so there is no password to change.');
      const { error } = await db.auth.admin.updateUserById(row.auth_id, { password }); if (error) throw error;
    }
    return Response.json({ success: true });
  } catch (e) { return failure(e, `PUT ${WHERE}`); }
}

export async function DELETE(req: Request) {
  try {
    const me = await requireAdmin(req); const db = serviceClient(); const row = await target(db, me, text(((await req.json()) as Body).app_user_id));
    if (row.id === me.appUserId) throw new HttpError(400, 'You cannot delete your own login.');
    if (normRole(row.role) === 'SUPER_ADMIN') await keepOneAdmin(db, row.id);
    const { error } = await db.from('app_users').delete().eq('id', row.id); if (error) throw error;
    if (row.auth_id) { const { error: e2 } = await db.auth.admin.deleteUser(row.auth_id); if (e2) throw e2; }
    return Response.json({ success: true });
  } catch (e) { return failure(e, `DELETE ${WHERE}`); }
}
