import { supabase } from '@/lib/supabase/client';
import { ROLE_LABELS } from '@/lib/utils/roles';
import { Employee } from './employeeService';

export interface AppUser {
  id?: string;
  employee_id: string;
  email: string;
  role: string;
  role_id?: string;
  status: string;
  department?: string;
  avatar_url?: string;
  last_login?: string;
  created_at?: string;
  auth_id?: string;

  // Joined relation
  employees?: Employee;
}

export const USER_ROLES = Object.keys(ROLE_LABELS);

const one = (u: Record<string, unknown>) => ({ ...u, employees: Array.isArray(u.employees) ? u.employees[0] || null : u.employees || null }) as unknown as AppUser;

export async function getUsers(): Promise<AppUser[]> {
  const { data, error } = await supabase.from('app_users').select('*, employees(*)').order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []).map(one);
}

export async function getUserById(id: string): Promise<AppUser | null> {
  const { data, error } = await supabase.from('app_users').select('*, employees(*)').eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? one(data) : null;
}

/** Logins are made, changed and removed by the server, which first checks that the caller is an administrator. */
async function admin(method: 'POST' | 'PUT' | 'DELETE', body: Record<string, unknown>) {
  const { data } = await supabase.auth.getSession();
  const res = await fetch('/api/admin/users', { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token || ''}` }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'The user could not be saved.');
  return json;
}

export const createUser = async (userData: Record<string, unknown>): Promise<AppUser> => (await admin('POST', userData)).user;
export const updateUser = async (id: string, updates: Record<string, unknown>): Promise<void> => { await admin('PUT', { ...updates, app_user_id: id }); };
export const updateUserStatus = (id: string, status: string): Promise<void> => updateUser(id, { status });
export const deleteUser = async (id: string): Promise<void> => { await admin('DELETE', { app_user_id: id }); };
