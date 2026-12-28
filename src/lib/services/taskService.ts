import { supabase } from '@/lib/supabase/client';
import { mustChange } from '@/lib/utils/errors';

export interface Task {
  id?: string;
  project_id: string;
  title: string;
  description?: string;
  assigned_to?: string | null;
  status: string;
  priority: string;
  due_date?: string | null;
  completed_at?: string | null;
  created_at?: string;
  projects?: { name: string } | null;
  employees?: { name: string; role: string } | null;
}

export const TASK_STATUSES = ['To Do', 'In Progress', 'Review', 'Completed', 'Blocked'];
export const TASK_PRIORITIES = ['Low', 'Medium', 'High', 'Critical'];

export async function getAllTasks(): Promise<Task[]> {
  const { data, error } = await supabase
    .from('tasks')
    .select('*, projects(name), employees(name, role)')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function createTask(task: Partial<Task>): Promise<Task> {
  const { data, error } = await supabase
    .from('tasks')
    .insert([task])
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function updateTaskStatus(id: string, status: string): Promise<void> {
  const updates: Record<string, unknown> = { status, completed_at: status === 'Completed' ? new Date().toISOString() : null };
  
  await mustChange(supabase.from('tasks').update(updates).eq('id', id).select('id'));
}

export async function updateTask(id: string, updates: Partial<Task>): Promise<void> {
  await mustChange(supabase.from('tasks').update(updates).eq('id', id).select('id'));
}

export async function deleteTask(id: string): Promise<void> {
  await mustChange(supabase.from('tasks').delete().eq('id', id).select('id'));
}
