import { supabase } from '@/lib/supabase/client';
import { mustChange } from '@/lib/utils/errors';

export interface LeaveRequest {
  id?: string;
  employee_id: string;
  leave_type: string;
  start_date: string;
  end_date: string;
  status?: string;
  reason?: string;
  approved_by?: string | null;
  created_at?: string;
  current_approval_step?: number;
  // Joined field from employees table
  employees?: { name: string; role: string; department: string; manager_id?: string | null } | null;
}

export async function getLeaveRequests(): Promise<LeaveRequest[]> {
  const { data, error } = await supabase
    .from('leave_requests')
    .select('*, employees:employees!leave_requests_employee_id_fkey(name, role, department, manager_id)')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching leave requests:', error);
    throw error;
  }
  return data || [];
}

export async function createLeaveRequest(leaveData: Partial<LeaveRequest>): Promise<LeaveRequest> {
  const { data, error } = await supabase
    .from('leave_requests')
    .insert([{ ...leaveData, current_approval_step: 1 }])
    .select()
    .single();

  if (error) {
    console.error('Error creating leave request:', error);
    throw error;
  }
  return data;
}

/** Approves or rejects the current step. The database checks whose turn it is, records who signed, moves to the next step and updates the balance. */
export async function updateLeaveStatus(id: string, status: 'Approved' | 'Rejected', _currentStep?: number): Promise<{ status: string; current_approval_step?: number }> {
  void _currentStep;
  const { data, error } = await supabase.from('leave_requests').update({ status }).eq('id', id).select('id, status, current_approval_step');
  if (error) throw error;
  if (!data?.length) throw new Error('Nothing was changed. Your role does not allow this, or the request is gone.');
  return data[0];
}

export async function getEmployees() {
  const { data, error } = await supabase
    .from('employees')
    .select('id, name, role, department')
    .eq('status', 'Active')
    .order('name');

  if (error) {
    console.error('Error fetching employees:', error);
    throw error;
  }
  return data || [];
}

export async function deleteLeaveRequest(id: string): Promise<void> {
  await mustChange(supabase.from('leave_requests').delete().eq('id', id).select('id'));
}
