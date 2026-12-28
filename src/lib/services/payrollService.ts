import { supabase } from '@/lib/supabase/client';
import { lastDayOfMonth } from '@/lib/utils/dates';
import { salaryOf } from './employeeService';

export interface PayrollRun {
  id?: string;
  employee_id: string;
  period_month: number;
  period_year: number;
  working_days: number;
  present_days: number;
  absent_days: number;
  leave_days: number;
  half_days: number;
  on_duty_days: number;
  gross_salary: number;
  absent_deduction: number;
  half_day_deduction: number;
  pf_deduction?: number;
  esi_deduction?: number;
  tax_deduction?: number;
  net_salary: number;
  status: string;
  remarks?: string;
  generated_by?: string;
  generated_at?: string;
  employees?: { name: string; role: string; department: string; salary?: number } | null;
}

export interface EmployeePayrollSummary {
  employee_id: string;
  name: string;
  role: string;
  department: string;
  salary: number; // monthly gross
  working_days: number;
  present_days: number;
  absent_days: number;
  leave_days: number;
  half_days: number;
  wfh_days: number;
  on_duty_days: number;
  daily_rate: number;
  absent_deduction: number;
  half_day_deduction: number;
  pf_deduction: number;
  esi_deduction: number;
  tax_deduction: number;
  total_deductions: number;
  net_salary: number;
  unmarked_days?: number;
  existing_run?: PayrollRun | null;
}

const WORKING_DAYS_PER_MONTH = 26;
/** ESI applies only up to this monthly wage. */
export const ESI_WAGE_LIMIT = 21000;
export const PF_WAGE_CEILING = 15000;

export interface PayrollConfig {
  pfPct?: number;   // employee share, default 12%
  esiPct?: number;  // employee share, default 0.75%
  taxPct?: number;  // default 0%
  /** Work out PF on at most Rs 15,000 of wages. */
  pfCeiling?: boolean;
}

export interface MonthDays { present: number; wfh: number; onDuty: number; leave: number; unpaidLeave: number; half: number; holiday: number; absent: number; unmarked: number }

/** One status per date for the month. Approved leave fills days that nobody marked. */
export function countDays(marks: Map<string, string>, leaves: { start_date: string; end_date: string; leave_type?: string }[], year: number, month: number): MonthDays {
  const day = new Map(marks); const total = new Date(year, month, 0).getDate(); let sundays = 0;
  for (let d = 1; d <= total; d++) {
    const date = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`; const sunday = new Date(year, month - 1, d).getDay() === 0; if (sunday) sundays++;
    if (day.has(date) || sunday) continue;
    const l = leaves.find((x) => x.start_date.slice(0, 10) <= date && x.end_date.slice(0, 10) >= date);
    if (l) day.set(date, /unpaid|loss of pay/i.test(l.leave_type || '') ? 'Unpaid Leave' : 'Leave');
  }
  const c = (s: string) => [...day.values()].filter((x) => x === s).length;
  const r = { present: c('Present') + c('Work From Home') + c('On Duty'), wfh: c('Work From Home'), onDuty: c('On Duty'), leave: c('Leave'), unpaidLeave: c('Unpaid Leave'), half: c('Half Day'), holiday: c('Holiday'), absent: c('Absent') };
  const expected = Math.min(WORKING_DAYS_PER_MONTH, total - Math.max(sundays, c('Week Off')));
  return { ...r, unmarked: Math.max(0, expected - (r.present + r.leave + r.unpaidLeave + r.half + r.holiday + r.absent)) };
}

/** Salary for one month. Each day is counted once; pay is cut only for absence, unpaid leave, unmarked days and half of a half day. */
export function computePay(salary: number, d: MonthDays, config: PayrollConfig = {}) {
  const daily = salary / WORKING_DAYS_PER_MONTH; const unpaid = d.absent + d.unpaidLeave + d.unmarked;
  const absentDeduction = Math.min(salary, Math.round(unpaid * daily)); const halfDeduction = Math.min(salary - absentDeduction, Math.round(d.half * daily / 2));
  const earned = salary - absentDeduction - halfDeduction;
  const pf = Math.round((config.pfCeiling ? Math.min(earned, PF_WAGE_CEILING) : earned) * (config.pfPct ?? 12) / 100);
  const esi = salary > 0 && salary <= ESI_WAGE_LIMIT ? Math.ceil(Number((earned * (config.esiPct ?? 0.75) / 100).toFixed(4))) : 0;
  const tax = Math.round(earned * (config.taxPct ?? 0) / 100);
  const total = absentDeduction + halfDeduction + pf + esi + tax;
  return { daily, unpaid, absentDeduction, halfDeduction, earned, pf, esi, tax, total, net: Math.max(0, salary - total) };
}

export async function computePayroll(
  month: number,
  year: number,
  config?: PayrollConfig
): Promise<EmployeePayrollSummary[]> {
  // Fetch all active employees with salary
  const { data: employees, error: empErr } = await supabase
    .from('employees')
    .select('id, name, role, department, employee_pay(salary)')
    .eq('status', 'Active')
    .order('name');
  if (empErr) throw empErr;

  // Fetch existing payroll runs for this period
  const { data: existingRuns, error: runErr } = await supabase
    .from('payroll_runs')
    .select('*')
    .eq('period_month', month)
    .eq('period_year', year);
  if (runErr) throw runErr;
  const runsMap = new Map((existingRuns || []).map(r => [r.employee_id, r]));

  // Fetch attendance for this month
  const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
  const endDate = lastDayOfMonth(year, month);

  const { data: attendance, error: attErr } = await supabase
    .from('attendance')
    .select('employee_id, status, date')
    .gte('date', startDate)
    .lte('date', endDate);
  if (attErr) throw attErr;

  const { data: leaves, error: leaveErr } = await supabase
    .from('leave_requests')
    .select('employee_id, leave_type, start_date, end_date')
    .eq('status', 'Approved')
    .lte('start_date', endDate)
    .gte('end_date', startDate);
  if (leaveErr) throw leaveErr;

  const marks = new Map<string, Map<string, string>>();
  for (const a of attendance || []) (marks.get(a.employee_id) || marks.set(a.employee_id, new Map()).get(a.employee_id)!).set(String(a.date).slice(0, 10), a.status);

  return (employees || []).map((emp) => {
    const monthlySalary = salaryOf(emp);
    const d = countDays(marks.get(emp.id) || new Map(), (leaves || []).filter((l) => l.employee_id === emp.id), year, month);
    const p = computePay(monthlySalary, d, config);
    return {
      employee_id: emp.id,
      name: emp.name,
      role: emp.role,
      department: emp.department,
      salary: monthlySalary,
      working_days: WORKING_DAYS_PER_MONTH,
      present_days: d.present,
      absent_days: p.unpaid,
      leave_days: d.leave,
      half_days: d.half,
      wfh_days: d.wfh,
      on_duty_days: d.onDuty,
      daily_rate: p.daily,
      absent_deduction: p.absentDeduction,
      half_day_deduction: p.halfDeduction,
      pf_deduction: p.pf,
      esi_deduction: p.esi,
      tax_deduction: p.tax,
      total_deductions: p.total,
      net_salary: p.net,
      unmarked_days: d.unmarked,
      existing_run: runsMap.get(emp.id) || null,
    };
  });
}

export async function savePayrollRun(
  summary: EmployeePayrollSummary,
  month: number,
  year: number,
  generatedBy: string = 'System'
): Promise<void> {
  const payload = {
    employee_id: summary.employee_id,
    period_month: month,
    period_year: year,
    working_days: summary.working_days,
    present_days: summary.present_days,
    absent_days: summary.absent_days,
    leave_days: summary.leave_days,
    half_days: summary.half_days,
    on_duty_days: summary.on_duty_days,
    gross_salary: summary.salary,
    absent_deduction: summary.absent_deduction,
    half_day_deduction: summary.half_day_deduction,
    pf_deduction: summary.pf_deduction,
    esi_deduction: summary.esi_deduction,
    tax_deduction: summary.tax_deduction,
    net_salary: summary.net_salary,
    status: 'Generated',
    generated_by: generatedBy,
  };

  const { error } = await supabase
    .from('payroll_runs')
    .upsert([payload], { onConflict: 'employee_id,period_month,period_year' });
  if (error) throw error;
}

export async function getPayrollHistory(employeeId: string): Promise<PayrollRun[]> {
  const { data, error } = await supabase
    .from('payroll_runs')
    .select('*')
    .eq('employee_id', employeeId)
    .order('period_year', { ascending: false })
    .order('period_month', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function getAllPayrollRuns(month?: number, year?: number): Promise<PayrollRun[]> {
  let query = supabase
    .from('payroll_runs')
    .select('*, employees(name, role, department)')
    .order('period_year', { ascending: false })
    .order('period_month', { ascending: false })
    .order('generated_at', { ascending: false });

  if (month !== undefined) {
    query = query.eq('period_month', month);
  }
  if (year !== undefined) {
    query = query.eq('period_year', year);
  }

  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export async function deletePayrollRun(id: string): Promise<void> {
  const { error } = await supabase.from('payroll_runs').delete().eq('id', id);
  if (error) throw error;
}

export const MONTHS = [
  'January','February','March','April','May','June',
  'July','August','September','October','November','December'
];

