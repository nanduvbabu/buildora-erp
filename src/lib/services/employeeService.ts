import { supabase } from '@/lib/supabase/client';
import { mustChange } from '@/lib/utils/errors';

export interface Employee {
  id?: string;
  employee_id?: string;
  name: string;
  email?: string;
  phone?: string;
  role: string;
  department?: string;
  project?: string;
  status: string;
  joining_date?: string;
  salary?: number;
  avatar_url?: string;
  manager_id?: string | null;
  created_at?: string;
  updated_at?: string;
}

/** The salary sits in its own table that only HR, accounts and directors (and the person) can read. */
export function salaryOf(row: { salary?: number | null; employee_pay?: unknown }): number {
  const p = (Array.isArray(row.employee_pay) ? row.employee_pay[0] : row.employee_pay) as { salary?: number } | null | undefined;
  return Number(p?.salary ?? row.salary ?? 0);
}
const flat = (row: Record<string, unknown>): Employee => { const { employee_pay, ...e } = row; return { ...e, salary: employee_pay && (!Array.isArray(employee_pay) || employee_pay.length) ? salaryOf(row) : ((e.salary as number | null) ?? undefined) } as Employee; };
const WITH_PAY = '*, employee_pay(salary)';

export async function getEmployees(): Promise<Employee[]> {
  const { data, error } = await supabase.from('employees').select(WITH_PAY).order('created_at', { ascending: true });
  if (error) throw error;
  return ((data || []) as unknown as Record<string, unknown>[]).map(flat);
}

export async function createEmployee(employeeData: Partial<Employee>): Promise<Employee> {
  const { data, error } = await supabase.from('employees').insert([employeeData]).select().single();
  if (error) throw error;
  return data;
}

export async function updateEmployee(id: string, updates: Partial<Employee>): Promise<void> {
  await mustChange(supabase.from('employees').update(updates).eq('id', id).select('id'));
}

export async function getEmployeeById(id: string): Promise<Employee | null> {
  const { data, error } = await supabase.from('employees').select(WITH_PAY).eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? flat(data as unknown as Record<string, unknown>) : null;
}

export async function deleteEmployee(id: string): Promise<void> {
  await mustChange(supabase.from('employees').delete().eq('id', id).select('id'));
}

/** The salary is kept apart from the employee record, so only the people who may see pay can read it. */
export async function saveSalary(employeeId: string, salary: number): Promise<void> {
  const { error } = await supabase.from('employee_pay').upsert([{ employee_id: employeeId, salary }], { onConflict: 'employee_id' });
  if (error) throw error;
}
