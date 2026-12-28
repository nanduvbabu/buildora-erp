import { supabase } from '@/lib/supabase/client';

export type AttendanceStatus =
  | 'Present'
  | 'Absent'
  | 'Half Day'
  | 'Leave'
  | 'Week Off'
  | 'Holiday'
  | 'Work From Home'
  | 'On Duty';

export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';
export const STATUS_CONFIG: Record<AttendanceStatus, { label: string; tone: StatusTone; short: string }> = {
  Present: { label: 'Present', tone: 'success', short: 'P' },
  Absent: { label: 'Absent', tone: 'danger', short: 'A' },
  'Half Day': { label: 'Half day', tone: 'warning', short: '½' },
  Leave: { label: 'On leave', tone: 'info', short: 'L' },
  'Week Off': { label: 'Weekly off', tone: 'neutral', short: 'W' },
  Holiday: { label: 'Holiday', tone: 'neutral', short: 'H' },
  'Work From Home': { label: 'Work from home', tone: 'success', short: 'WH' },
  'On Duty': { label: 'On duty', tone: 'success', short: 'D' },
};

export const ALL_STATUSES = Object.keys(STATUS_CONFIG) as AttendanceStatus[];
/** Share of a day worked for each mark. Days off count for nothing either way. */
export const WORKED: Partial<Record<AttendanceStatus, number>> = { Present: 1, 'Work From Home': 1, 'On Duty': 1, 'Half Day': 0.5, Absent: 0, Leave: 0 };
/** Hours between two times. A shift that ends after midnight is counted into the next day. */
export function hoursWorked(r?: Pick<AttendanceRecord, 'status' | 'check_in' | 'check_out'>, fullDay = 8): number {
  if (!r?.status) return 0;
  const at = (v?: string) => { const m = /^(\d{1,2}):(\d{2})/.exec(v || ''); return m ? +m[1] * 60 + +m[2] : null; }; const a = at(r.check_in), b = at(r.check_out);
  if (a !== null && b !== null && a !== b) return Math.round(((b - a + 1440) % 1440) / 6) / 10;
  return (WORKED[r.status] || 0) * fullDay;
}

export interface AttendanceRecord {
  id?: string;
  employee_id: string;
  date: string;
  status: AttendanceStatus | null;
  check_in?: string;
  check_out?: string;
  notes?: string;
  remarks?: string;
  marked_by?: string;
  created_at?: string;
  employees?: { name: string; role: string; department: string; project: string } | null;
}

export interface AuditLogEntry {
  id: string;
  attendance_id: string;
  employee_id: string;
  date: string;
  previous_status: string | null;
  new_status: string;
  changed_by: string;
  reason: string | null;
  remarks: string | null;
  changed_at: string;
  employees?: { name: string; role: string; department: string } | null;
}

// Fetch all employees with their attendance for a given date
export async function getDailyAttendance(date: string): Promise<AttendanceRecord[]> {
  const { data: employees, error: empError } = await supabase
    .from('employees')
    .select('id, name, role, department, project, status')
    .order('name');

  if (empError) throw empError;

  const { data: attendance, error: attError } = await supabase
    .from('attendance')
    .select('*')
    .eq('date', date);

  if (attError) throw attError;

  const attendanceMap = new Map((attendance || []).map(a => [a.employee_id, a]));

  return (employees || []).filter(emp => !emp.status || emp.status === 'Active' || attendanceMap.has(emp.id)).map(emp => {
    const record = attendanceMap.get(emp.id);
    return {
      id: record?.id,
      employee_id: emp.id,
      date,
      status: record?.status ?? null,
      check_in: record?.check_in,
      check_out: record?.check_out,
      notes: record?.notes,
      remarks: record?.remarks,
      marked_by: record?.marked_by,
      employees: { name: emp.name, role: emp.role, department: emp.department, project: emp.project },
    };
  });
}

// Upsert attendance and write audit log
export async function markAttendance(
  employeeId: string,
  date: string,
  status: AttendanceStatus,
  reason: string,
  remarks: string,
  existingRecord?: AttendanceRecord,
  markedBy: string = 'System',
  times?: { check_in: string | null; check_out: string | null }
): Promise<void> {
  let attendanceId: string;
  const previousStatus = existingRecord?.status ?? null;

  if (existingRecord?.id) {
    // Update existing
    const { data, error } = await supabase
      .from('attendance')
      .update({ status, notes: reason, remarks, marked_by: markedBy, ...times })
      .eq('id', existingRecord.id)
      .select('id')
      .single();
    if (error) throw error;
    attendanceId = data.id;
  } else {
    // Insert new
    const { data, error } = await supabase
      .from('attendance')
      .insert([{ employee_id: employeeId, date, status, notes: reason, remarks, marked_by: markedBy, ...times }])
      .select('id')
      .single();
    if (error) throw error;
    attendanceId = data.id;
  }

  // Write audit log entry
  const { error: logErr } = await supabase.from('attendance_audit_log').insert([{
    attendance_id: attendanceId,
    employee_id: employeeId,
    date,
    previous_status: previousStatus,
    new_status: status,
    changed_by: markedBy,
    reason: reason || null,
    remarks: remarks || null,
  }]);
  if (logErr) throw logErr;
}

// Bulk mark attendance
export async function bulkMarkAttendance(employeeIds: string[], date: string, status: AttendanceStatus, markedBy: string = 'System'): Promise<void> {
  if (!employeeIds.length) return;
  const { data: before, error: readErr } = await supabase.from('attendance').select('employee_id, status').eq('date', date).in('employee_id', employeeIds);
  if (readErr) throw readErr;
  const old = new Map((before || []).map((r) => [r.employee_id, r.status as string]));
  const { data: saved, error } = await supabase
    .from('attendance')
    .upsert(employeeIds.map((employee_id) => ({ employee_id, date, status, notes: 'Bulk mark', marked_by: markedBy })), { onConflict: 'employee_id,date' })
    .select('id, employee_id');
  if (error) throw error;
  const { error: logErr } = await supabase.from('attendance_audit_log').insert((saved || []).map((r) => ({ attendance_id: r.id, employee_id: r.employee_id, date, previous_status: old.get(r.employee_id) ?? null, new_status: status, changed_by: markedBy, reason: 'Bulk mark' })));
  if (logErr) throw logErr;
}

// Fetch audit log for an employee/date
export async function getAuditLog(employeeId: string, date: string): Promise<AuditLogEntry[]> {
  const { data, error } = await supabase
    .from('attendance_audit_log')
    .select('*')
    .eq('employee_id', employeeId)
    .eq('date', date)
    .order('changed_at', { ascending: false });

  if (error) throw error;
  return data || [];
}

// Fetch all audit logs with optional filters
export async function getAllAuditLogs(filters?: {
  employeeId?: string;
  startDate?: string;
  endDate?: string;
}): Promise<AuditLogEntry[]> {
  let query = supabase
    .from('attendance_audit_log')
    .select('*, employees:employee_id(name, role, department)')
    .order('changed_at', { ascending: false });

  if (filters?.employeeId) {
    query = query.eq('employee_id', filters.employeeId);
  }
  if (filters?.startDate) {
    query = query.gte('date', filters.startDate);
  }
  if (filters?.endDate) {
    query = query.lte('date', filters.endDate);
  }

  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

// Fetch employee attendance for a date range
export async function getEmployeeAttendanceRange(
  employeeId: string,
  startDate: string,
  endDate: string
): Promise<AttendanceRecord[]> {
  const { data, error } = await supabase
    .from('attendance')
    .select('*, employees:employee_id(name, role, department, project)')
    .eq('employee_id', employeeId)
    .gte('date', startDate)
    .lte('date', endDate)
    .order('date', { ascending: true });

  if (error) throw error;
  return data || [];
}

// Fetch all attendance records for a month/year
export async function getMonthlyAttendance(
  year: number,
  month: number
): Promise<AttendanceRecord[]> {
  const startStr = `${year}-${String(month).padStart(2, '0')}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const endStr = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  // The API returns at most 1,000 rows at a time, and a month for 40 people is more than that.
  const all: AttendanceRecord[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('attendance')
      .select('*, employees:employee_id(name, role, department, project)')
      .gte('date', startStr)
      .lte('date', endStr)
      .order('date', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + 999);
    if (error) throw error;
    all.push(...((data || []) as AttendanceRecord[]));
    if (!data || data.length < 1000) return all;
  }
}

