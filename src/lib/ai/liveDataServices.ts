import { createClient } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase/client';

/**
 * Returns a per-request Supabase client carrying the caller's JWT so RLS applies.
 * Never uses SUPABASE_SERVICE_ROLE_KEY.
 */
export function getScopedClient(authHeader?: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (authHeader && url && anonKey) {
    return createClient(url, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return supabase;
}

export interface PendingApprovalsSummary {
  leaveRequests: Array<{
    id: string;
    employeeName: string;
    leaveType: string;
    startDate: string;
    endDate: string;
    days: number;
    reason: string;
  }>;
  expenses: Array<{
    id: string;
    employeeName: string;
    category: string;
    amount: number;
    description: string;
    date: string;
  }>;
  totalCount: number;
}

export interface TaskSummaryItem {
  id: string;
  title: string;
  status: string;
  priority: string;
  dueDate?: string;
  assignedTo?: string;
  project?: string;
}

export interface EntitySummary {
  type: 'project' | 'employee' | 'client' | 'vendor' | 'site_report' | 'general';
  title: string;
  subtitle?: string;
  status?: string;
  metrics: Array<{ label: string; value: string | number }>;
  highlights: string[];
  actionLink?: { href: string; label: string };
}

type Named = { name?: string } | { name?: string }[] | null;
const nameOf = (x: unknown) => ((Array.isArray(x) ? x[0] : x) as { name?: string } | null)?.name;
const inr = (v: unknown) => `₹${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const day = (v?: string | null) => (v ? new Date(`${v}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Not set');

/** Leave and expenses that nobody has decided yet, as far as this person may see them. */
export async function getPendingApprovals(authHeader?: string): Promise<PendingApprovalsSummary> {
  const db = getScopedClient(authHeader);
  const [l, e] = await Promise.all([
    db.from('leave_requests').select('id, leave_type, start_date, end_date, reason, employees:employees!leave_requests_employee_id_fkey(name)', { count: 'exact' }).eq('status', 'Pending').order('created_at', { ascending: false }).limit(10),
    db.from('expenses').select('id, title, category, amount, date, employees:employees!expenses_submitted_by_fkey(name)', { count: 'exact' }).eq('status', 'Pending').order('created_at', { ascending: false }).limit(10),
  ]);
  if (l.error) throw l.error;
  if (e.error) throw e.error;
  return {
    leaveRequests: l.data.map((r) => ({ id: r.id, employeeName: nameOf(r.employees as Named) || 'Former employee', leaveType: r.leave_type, startDate: r.start_date, endDate: r.end_date, days: Math.round((Date.parse(r.end_date) - Date.parse(r.start_date)) / 864e5) + 1, reason: r.reason || 'No reason given' })),
    expenses: e.data.map((r) => ({ id: r.id, employeeName: nameOf(r.employees as Named) || 'Former employee', category: r.category, amount: Number(r.amount) || 0, description: r.title, date: r.date })),
    totalCount: (l.count ?? l.data.length) + (e.count ?? e.data.length),
  };
}

/** Open tasks, the most urgent dates first. */
export async function getTasksSummary(options?: { priority?: string; mine?: string }, authHeader?: string): Promise<TaskSummaryItem[]> {
  const db = getScopedClient(authHeader);
  let q = db.from('tasks').select('id, title, status, priority, due_date, assigned_to, projects(name), employees!inner(name, email)');
  if (!options?.mine) q = db.from('tasks').select('id, title, status, priority, due_date, assigned_to, projects(name), employees(name, email)') as unknown as typeof q;
  else q = q.eq('employees.email', options.mine);
  if (options?.priority) q = q.in('priority', ['High', 'Urgent', 'Critical']);
  const { data, error } = await q.neq('status', 'Completed').order('due_date', { ascending: true, nullsFirst: false }).limit(10);
  if (error) throw error;
  return (data || []).map((t) => ({ id: t.id, title: t.title, status: t.status, priority: t.priority, dueDate: day(t.due_date), assignedTo: nameOf(t.employees) || 'Nobody', project: nameOf(t.projects) || 'No project' }));
}

/** Facts about one project, person or client. Only what the records say; missing facts are left out. */
export async function summarizeParticularEntity(query: string, authHeader?: string, money = false): Promise<EntitySummary | null> {
  const db = getScopedClient(authHeader); const clean = query.replace(/[,()%*\\"]/g, ' ').trim(); if (!clean) return null;
  const facts = (list: [string, unknown][]) => list.filter(([, v]) => v !== null && v !== undefined && v !== '').map(([label, value]) => ({ label, value: String(value) }));
  const p = await db.from('projects').select('id, project_code, name, client, status, completion_pct, budget, start_date, end_date, location').or(`name.ilike.%${clean}%,project_code.ilike.%${clean}%`).limit(1); if (p.error) throw p.error;
  if (p.data[0]) { const r = p.data[0]; return { type: 'project', title: r.name, subtitle: [r.project_code, r.client].filter(Boolean).join(', '), status: r.status, metrics: facts([['Status', r.status], ['Progress', `${r.completion_pct ?? 0}%`], ['Budget', money && r.budget ? inr(r.budget) : null], ['Site', r.location], ['Finish', r.end_date ? day(r.end_date) : null]]), highlights: [], actionLink: { href: `/projects/${r.id}`, label: 'Open project' } }; }
  const e = await db.from('employees').select('id, employee_id, name, role, department, status, joining_date, phone, project').or(`name.ilike.%${clean}%,employee_id.ilike.%${clean}%`).limit(1); if (e.error) throw e.error;
  if (e.data[0]) { const r = e.data[0]; return { type: 'employee', title: r.name, subtitle: [r.employee_id, r.role].filter(Boolean).join(', '), status: r.status, metrics: facts([['Department', r.department], ['Status', r.status], ['Joined', r.joining_date ? day(r.joining_date) : null], ['Phone', r.phone], ['Site', r.project]]), highlights: [], actionLink: { href: `/employees/${r.id}`, label: 'Open employee' } }; }
  const c = await db.from('clients').select('id, name, contact_person, email, phone, status').ilike('name', `%${clean}%`).limit(1); if (c.error) throw c.error;
  if (c.data[0]) { const r = c.data[0]; return { type: 'client', title: r.name, status: r.status, metrics: facts([['Contact', r.contact_person], ['Email', r.email], ['Phone', r.phone], ['Status', r.status]]), highlights: [], actionLink: { href: '/clients', label: 'Open clients' } }; }
  return null;
}
