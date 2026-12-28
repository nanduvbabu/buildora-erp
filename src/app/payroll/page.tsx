'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { computePayroll, deletePayrollRun, ESI_WAGE_LIMIT, getAllPayrollRuns, MONTHS, savePayrollRun, type EmployeePayrollSummary, type PayrollRun } from '@/lib/services/payrollService';
import { getCompanySettings, type CompanySettings } from '@/lib/services/settingsService';
import { exportToCSV } from '@/lib/utils/csvExport';
import { friendlyError } from '@/lib/utils/errors';
import { printHtml, printPage, rs } from '@/lib/utils/print';
import { roleIn, roleLabel, seesPay } from '@/lib/utils/roles';
import { askConfirm, notify, showError } from '@/lib/ui/dialogs';
import type { Row } from '@/features/data';
import { DataTable, Drawer, Facts, Field, Kpis, Note, rupees, Tabs, useMe } from '@/features/ui';
import s from '@/features/features.module.css';

type Slip = Pick<PayrollRun, 'working_days' | 'present_days' | 'absent_days' | 'leave_days' | 'half_days' | 'gross_salary' | 'absent_deduction' | 'half_day_deduction' | 'net_salary'> & { name: string; role: string; department: string; pf: number; esi: number; tax: number; month: number; year: number; final: boolean };
const now = new Date(); const n = (v: unknown) => Number(v || 0);
const fromSummary = (x: EmployeePayrollSummary, month: number, year: number): Slip => ({ name: x.name, role: x.role, department: x.department, working_days: x.working_days, present_days: x.present_days, absent_days: x.absent_days, leave_days: x.leave_days, half_days: x.half_days, gross_salary: x.salary, absent_deduction: x.absent_deduction, half_day_deduction: x.half_day_deduction, net_salary: x.net_salary, pf: x.pf_deduction, esi: x.esi_deduction, tax: x.tax_deduction, month, year, final: false });
const fromRun = (r: PayrollRun): Slip => ({ ...r, name: r.employees?.name || 'Former employee', role: r.employees?.role || '', department: r.employees?.department || '', pf: n(r.pf_deduction), esi: n(r.esi_deduction), tax: n(r.tax_deduction), month: r.period_month, year: r.period_year, final: true });
/** True when the saved salary no longer matches today's attendance, leave or rates. */
const changed = (x: EmployeePayrollSummary) => !!x.existing_run && Math.abs(n(x.existing_run.net_salary) - x.net_salary) > 0.5;

export default function PayrollPage() {
  const me = useMe(); const may = seesPay(me.role); const canRun = roleIn(me.role, 'HR_MANAGER', 'ACCOUNTS_HEAD');
  const [tab, setTab] = useState<'run' | 'history'>('run'); const [month, setMonth] = useState(now.getMonth() + 1); const [year, setYear] = useState(now.getFullYear());
  const [pfPct, setPfPct] = useState<number>(12);
  const [esiPct, setEsiPct] = useState<number>(0.75);
  const [taxPct, setTaxPct] = useState<number>(0); const [pfCeiling, setPfCeiling] = useState(false);
  const [rows, setRows] = useState<EmployeePayrollSummary[]>([]); const [runs, setRuns] = useState<PayrollRun[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [busy, setBusy] = useState('');
  const [open, setOpen] = useState<EmployeePayrollSummary | null>(null); const [run, setRun] = useState<PayrollRun | null>(null); const [company, setCompany] = useState<CompanySettings>({}); const latest = useRef(0);
  useEffect(() => { void getCompanySettings().then(setCompany).catch(() => {}); }, []);
  const load = useCallback(async () => {
    if (!may) return; const mine = ++latest.current; setLoading(true);
    try { if (tab === 'run') { const r = await computePayroll(month, year, { pfPct, esiPct, taxPct, pfCeiling }); if (mine === latest.current) setRows(r); } else { const r = await getAllPayrollRuns(); if (mine === latest.current) setRuns(r); } if (mine === latest.current) setError(''); }
    catch (e) { if (mine === latest.current) setError(friendlyError(e)); } finally { if (mine === latest.current) setLoading(false); }
  }, [may, tab, month, year, pfPct, esiPct, taxPct, pfCeiling]);
  useEffect(() => { queueMicrotask(() => void load()); }, [load]);

  const byName = me.user?.employees?.name || me.user?.email || 'Payroll'; const total = (k: keyof EmployeePayrollSummary) => rows.reduce((a, r) => a + n(r[k]), 0);
  const noPay = rows.filter((r) => !r.salary); const todo = rows.filter((r) => r.salary > 0 && (!r.existing_run || changed(r))); const early = year > now.getFullYear() || (year === now.getFullYear() && month >= now.getMonth() + 1); const unmarked = rows.filter((r) => n(r.unmarked_days) > 0);
  const save = async (list: EmployeePayrollSummary[]) => {
    if (!list.length || busy) return; const again = list.filter(changed).length;
    if ((early || again || list.length > 1) && !(await askConfirm(`Save ${MONTHS[month - 1]} ${year} salary for ${list.length === 1 ? list[0].name : `${list.length} people`}?`, { action: 'Save salary', body: [early && 'This month is not over, so later days count as absent.', again && `${again} saved ${again === 1 ? 'salary' : 'salaries'} will be replaced.`, `Total to pay: ${rupees(list.reduce((a, r) => a + r.net_salary, 0))}.`].filter(Boolean).join(' ') }))) return;
    const failed: string[] = []; for (const [i, r] of list.entries()) { setBusy(`Saving ${i + 1} of ${list.length}`); try { await savePayrollRun(r, month, year, byName); } catch (e) { failed.push(`${r.name}: ${friendlyError(e)}`); } }
    setBusy(''); setOpen(null); if (failed.length) notify(`${failed.length} of ${list.length} were not saved`, 'bad', failed.slice(0, 3).join('. ')); else notify(list.length === 1 ? `Salary saved for ${list[0].name}` : `Salary saved for ${list.length} people`); await load();
  };
  const remove = async (r: PayrollRun) => { if (!(await askConfirm(`Delete this salary record?`, { action: 'Delete', danger: true, body: `${r.employees?.name}, ${MONTHS[r.period_month - 1]} ${r.period_year}. This cannot be undone.` }))) return; try { await deletePayrollRun(r.id!); setRun(null); notify('Salary record deleted'); await load(); } catch (e) { showError(e, 'The record was not deleted'); } };
  const print = (x: Slip) => printPage(printHtml(company, { kind: x.final ? 'Payslip' : 'Payslip (draft)', number: `${MONTHS[x.month - 1]} ${x.year}`, to: { label: 'Employee', name: x.name, lines: [x.role && roleLabel(x.role), x.department] }, facts: [['Paid days', x.working_days - x.absent_days - x.half_days / 2], ['Leave days', x.leave_days], ['Unpaid days', x.absent_days], ['Half days', x.half_days]], columns: [{ label: 'Particulars' }, { label: 'Earnings (₹)', right: true }, { label: 'Deductions (₹)', right: true }],
    rows: [['Monthly salary', rs(x.gross_salary), ''], ...([['Unpaid days', x.absent_deduction], ['Half days', x.half_day_deduction], ['Provident fund (employee)', x.pf], ['ESI (employee)', x.esi], ['Income tax (TDS)', x.tax]] as [string, number][]).filter(([, v]) => n(v)).map(([k, v]) => [k, '', rs(v)])], totals: [['Total deductions', rs(x.gross_salary - x.net_salary)], ['Net salary', rs(x.net_salary)]], words: x.net_salary, signs: ['Employee', 'For the company'] }));
  const title = (k: string) => { const [y, m] = k.split('-'); return `${MONTHS[Number(m) - 1]} ${y}`; };
  const facts = (x: Slip) => <Facts items={[['Monthly salary', rupees(x.gross_salary)], ['Days worked', x.present_days], ['Paid leave', x.leave_days], ['Unpaid days', x.absent_days], ['Half days', x.half_days], ['Cut for unpaid days', rupees(x.absent_deduction)], ['Cut for half days', rupees(x.half_day_deduction)], ['PF', rupees(x.pf)], ['ESI', rupees(x.esi)], ['Income tax', rupees(x.tax)], ['Net salary', <b key="n">{rupees(x.net_salary)}</b>]]} />;

  if (!may) return <div className={s.page}><PageHeader group="People" title="Payroll" /><Note>Your role does not include salaries.</Note></div>;
  return (
    <div className={s.page}>
      <PageHeader group="People" title="Payroll" help="Works out each salary from attendance and approved leave, then keeps a record." actions={tab === 'run' && canRun && <button type="button" className={`${s.btn} ${s.main}`} disabled={!!busy || loading || !todo.length} onClick={() => void save(todo)}>{busy || (todo.length ? `Save ${todo.length} ${todo.length === 1 ? 'salary' : 'salaries'}` : 'All saved')}</button>} />
      <Tabs label="Payroll sections" value={tab} onChange={setTab} items={[['run', 'Monthly salary'], ['history', 'Saved records']]} />
      {error && <Note tone="bad">{error} <button type="button" className={s.link} onClick={() => void load()}>Try again</button></Note>}
      {tab === 'run' ? <>
        <section className={s.panel} aria-label="Month and rates"><div className={s.form}>
          <Field label="Month"><select value={month} onChange={(e) => setMonth(Number(e.target.value))}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></Field>
          <Field label="Year"><select value={year} onChange={(e) => setYear(Number(e.target.value))}>{[-2, -1, 0, 1].map((d) => now.getFullYear() + d).map((y) => <option key={y}>{y}</option>)}</select></Field>
          <Field label="PF, employee share (%)"><input type="number" min="0" max="20" step="0.5" value={pfPct} onChange={(e) => setPfPct(n(e.target.value))} /></Field>
          <Field label="PF is worked out on"><select value={pfCeiling ? '1' : ''} onChange={(e) => setPfCeiling(!!e.target.value)}><option value="">The full salary earned</option><option value="1">At most ₹15,000</option></select></Field>
          <Field label="ESI, employee share (%)" hint={`Only for salaries up to ${rupees(ESI_WAGE_LIMIT)}`}><input type="number" min="0" max="5" step="0.05" value={esiPct} onChange={(e) => setEsiPct(n(e.target.value))} /></Field>
          <Field label="Income tax (%)" hint="One flat rate for everyone. Leave 0 if your accountant works out TDS."><input type="number" min="0" max="40" step="0.5" value={taxPct} onChange={(e) => setTaxPct(n(e.target.value))} /></Field>
        </div></section>
        {early && !loading && <Note tone="warn">{MONTHS[month - 1]} {year} is not over. Days without attendance count as unpaid, so save the salaries after the last day is marked.</Note>}
        {!early && unmarked.length > 0 && <Note tone="warn">{unmarked.length} {unmarked.length === 1 ? 'person has' : 'people have'} days with no attendance. Those days are unpaid until you mark them.</Note>}
        {noPay.length > 0 && <Note tone="warn">No salary is set for {noPay.slice(0, 3).map((r) => r.name).join(', ')}{noPay.length > 3 ? ` and ${noPay.length - 3} others` : ''}. Add it on the employee’s page.</Note>}
        {!loading && <Kpis items={[{ label: 'People', value: rows.length, meta: `${rows.filter((r) => r.existing_run).length} saved` }, { label: 'Monthly salaries', value: rupees(total('salary')) }, { label: 'Deductions', value: rupees(total('total_deductions')), meta: `PF ${rupees(total('pf_deduction'))}, ESI ${rupees(total('esi_deduction'))}` }, { label: 'To pay', value: rupees(total('net_salary')) }]} />}
        {loading ? <p className={s.muted} role="status">Working out salaries…</p> : <DataTable label="Monthly salary" lead={<span className={s.count}>Open a person to print a payslip.</span>}
          tools={(shown) => <button type="button" className={s.btn} disabled={!shown.length} onClick={() => exportToCSV(`Payroll_${MONTHS[month - 1]}_${year}`, ['Employee', 'Role', 'Department', 'Monthly salary', 'Worked', 'Paid leave', 'Unpaid', 'Half days', 'Cut for days', `PF ${pfPct}%`, `ESI ${esiPct}%`, 'Income tax', 'Total deductions', 'Net salary', 'Status'], shown.map((r) => [r.name, roleLabel(r.role), r.department || '', r.salary, r.present_days, r.leave_days, r.absent_days, r.half_days, r.absent_deduction + r.half_day_deduction, r.pf_deduction, r.esi_deduction, r.tax_deduction, r.total_deductions, r.net_salary, r.existing_run ? (changed(r as EmployeePayrollSummary) ? 'Changed since saved' : 'Saved') : 'Not saved']))}>Export CSV</button>} rows={rows.map((r) => ({ ...r, id: r.employee_id })) as Row[]} onOpen={(r) => setOpen(rows.find((x) => x.employee_id === r.employee_id) || null)} empty="No active employees." cols={[{ label: 'Employee', cell: (r) => r.name }, { label: 'Salary', right: true, cell: (r) => (r.salary ? rupees(r.salary) : 'Not set') }, { label: 'Worked', right: true, cell: (r) => r.present_days }, { label: 'Leave', right: true, cell: (r) => r.leave_days }, { label: 'Unpaid', right: true, cell: (r) => r.absent_days }, { label: 'Cut for days', right: true, cell: (r) => rupees(r.absent_deduction + r.half_day_deduction) }, { label: `PF ${pfPct}%`, right: true, cell: (r) => rupees(r.pf_deduction) }, { label: `ESI ${esiPct}%`, right: true, cell: (r) => rupees(r.esi_deduction) }, { label: 'Net salary', right: true, cell: (r) => <b>{rupees(r.net_salary)}</b> }, { label: 'Status', cell: (r) => { const c = changed(r as EmployeePayrollSummary); return <StatusBadge status={r.existing_run ? (c ? 'Changed' : 'Saved') : 'Not saved'} variant={r.existing_run ? (c ? 'warning' : 'success') : 'neutral'} />; } }]} />}
      </> : <>
        {loading ? <p className={s.muted} role="status">Loading…</p> : <DataTable label="Saved salary records" rows={runs as unknown as Row[]}
          tools={(shown) => <button type="button" className={s.btn} disabled={!shown.length} onClick={() => exportToCSV('payroll-records', ['Month', 'Employee', 'Department', 'Salary', 'Unpaid days', 'Cut for days', 'PF', 'ESI', 'Tax', 'Net salary', 'Saved by'], shown.map((r) => [title(`${r.period_year}-${r.period_month}`), r.employees?.name || '', r.employees?.department || '', r.gross_salary, r.absent_days, n(r.absent_deduction) + n(r.half_day_deduction), n(r.pf_deduction), n(r.esi_deduction), n(r.tax_deduction), r.net_salary, r.generated_by || '']))}>Export CSV</button>} onOpen={(r) => setRun(r as unknown as PayrollRun)} empty="No salary has been saved yet." cols={[{ label: 'Employee', cell: (r) => r.employees?.name || 'Former employee' }, { label: 'Month', cell: (r) => title(`${r.period_year}-${r.period_month}`) }, { label: 'Department', cell: (r) => r.employees?.department || '–' }, { label: 'Salary', right: true, cell: (r) => rupees(r.gross_salary) }, { label: 'Deductions', right: true, cell: (r) => rupees(n(r.gross_salary) - n(r.net_salary)) }, { label: 'Net salary', right: true, cell: (r) => <b>{rupees(r.net_salary)}</b> }]} />}
      </>}
      {open && <Drawer title={open.name} sub={`${MONTHS[month - 1]} ${year}`} onClose={() => setOpen(null)} footer={<><button type="button" className={s.btn} onClick={() => print({ ...fromSummary(open, month, year), final: !!open.existing_run && !changed(open) })}>Print payslip</button>{canRun && open.salary > 0 && (!open.existing_run || changed(open)) && <button type="button" className={`${s.btn} ${s.main}`} disabled={!!busy} onClick={() => void save([open])}>{open.existing_run ? 'Save the new amount' : 'Save salary'}</button>}</>}>
        {changed(open) && <Note tone="warn">Saved as {rupees(open.existing_run!.net_salary)}. Attendance, leave or rates have changed since then.</Note>}{n(open.unmarked_days) > 0 && <Note tone="warn">{open.unmarked_days} days have no attendance and count as unpaid.</Note>}{facts(fromSummary(open, month, year))}
        <p className={s.muted}>One day is the monthly salary divided by {open.working_days}: {rupees(open.daily_rate, 2)}.</p></Drawer>}
      {run && <Drawer title={run.employees?.name || 'Former employee'} sub={title(`${run.period_year}-${run.period_month}`)} onClose={() => setRun(null)} footer={<>{roleIn(me.role, 'HR_MANAGER') && <button type="button" className={`${s.btn} ${s.danger}`} onClick={() => void remove(run)}>Delete</button>}<button type="button" className={`${s.btn} ${s.main}`} onClick={() => print(fromRun(run))}>Print payslip</button></>}>{facts(fromRun(run))}{run.generated_by && <p className={s.muted}>Saved by {run.generated_by}.</p>}</Drawer>}
    </div>
  );
}
