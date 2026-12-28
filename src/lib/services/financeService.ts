import { supabase } from '@/lib/supabase/client';
import { mustChange } from '@/lib/utils/errors';

export interface Expense {
  id?: string;
  project_id: string;
  title: string;
  amount: number;
  category: string;
  date: string;
  status: string;
  submitted_by?: string | null;
  receipt_url?: string | null;
  notes?: string | null;
  approved_by?: string | null;
  current_approval_step?: number;
  cost_code_id?: string | null;
  created_at?: string;
  projects?: { name: string } | null;
  employees?: { name: string } | null;
}

export const EXPENSE_CATEGORIES = ['Materials', 'Equipment', 'Labor', 'Travel', 'Overhead', 'Other'];
export const EXPENSE_STATUSES = ['Pending', 'Approved', 'Rejected', 'Paid'];

export async function getExpenses(): Promise<Expense[]> {
  const { data, error } = await supabase
    .from('expenses')
    .select('*, projects(name), employees:employees!expenses_submitted_by_fkey(name)')
    .order('date', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function createExpense(expense: Partial<Expense>): Promise<Expense> {
  const { data, error } = await supabase
    .from('expenses')
    .insert([expense])
    .select()
    .single();
  if (error) throw error;
  return data;
}

/** The database checks the approver and the workflow. Returns the status reached; it stays Pending while another step is left. */
export async function updateExpenseStatus(id: string, status: string): Promise<string> {
  const { data, error } = await supabase.from('expenses').update({ status }).eq('id', id).select('id, status');
  if (error) throw error;
  if (!data?.length) throw new Error('Nothing was changed. Your role does not allow this, or the expense is gone.');
  return data[0].status;
}

export async function updateExpense(id: string, updates: Partial<Expense>): Promise<void> {
  await mustChange(supabase.from('expenses').update(updates).eq('id', id).select('id'));
}

export async function deleteExpense(id: string): Promise<void> {
  await mustChange(supabase.from('expenses').delete().eq('id', id).select('id'));
}

export async function uploadReceipt(file: File): Promise<string> {
  const ext = file.name.split('.').pop();
  const fileName = `${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${ext}`;
  const { error: uploadError } = await supabase.storage
    .from('receipts')
    .upload(fileName, file, { cacheControl: '3600', upsert: false });
  if (uploadError) throw uploadError;

  return fileName;
}

