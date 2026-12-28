'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { ChartCard, RankBars, shortRupees } from '@/components/charts';
import { exportToCSV } from '@/lib/utils/csvExport';
import { useRows, type Row } from '@/features/data';
import { n } from '@/features/calc';
import { DataTable, Kpis, Note, rupees, useMe } from '@/features/ui';
import s from '@/features/features.module.css';

const state = (r: Row) => (r.unbudgeted ? 'No budget' : n(r.variance_amount) < -0.5 ? 'Over budget' : n(r.budget_amount) > 0 && n(r.forecast_amount) / n(r.budget_amount) > 0.9 ? 'Close to budget' : 'On budget');
const tone = (x: string) => (x === 'On budget' ? 'success' : x === 'Close to budget' ? 'warning' : 'danger');

export default function CostControlPage() {
  const me = useMe(); const projects = useRows({ table: 'projects', select: 'id, name', order: 'name', asc: true }); const [picked, setPicked] = useState(''); const id = picked || projects.rows[0]?.id || '';
  const data = useRows({ table: 'v_cost_vs_budget', eq: { project_id: id }, order: 'cost_code', asc: true, skip: !id || !me.money });
  const sum = (k: string) => data.rows.reduce((a, r) => a + n(r[k]), 0); const over = data.rows.filter((r) => ['Over budget', 'No budget'].includes(state(r)));
  const budget = sum('budget_amount'), forecast = sum('forecast_amount');
  const chart = useMemo(() => [...data.rows].sort((a, b) => n(b.forecast_amount) - n(a.forecast_amount)).slice(0, 10).map((r) => ({ label: `${r.cost_code} ${r.cost_code_name}`, value: n(r.forecast_amount), budget: n(r.budget_amount) })), [data.rows]);
  if (!me.money) return <div className={s.page}><PageHeader group="Commercial" title="Cost control" /><Note>Your role does not include project costs.</Note></div>;
  return (
    <div className={s.page}>
      <PageHeader group="Commercial" title="Cost control" help="Budget, money spent and orders still to be billed, for each cost code. All before GST." actions={<select className={`${s.input} ${s.auto}`} aria-label="Project" value={id} onChange={(e) => setPicked(e.target.value)}>{projects.rows.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>} />
      {(projects.error || data.error) && <Note tone="bad">{projects.error || data.error}</Note>}
      {projects.loading || data.loading ? <p className={s.muted} role="status">Loading…</p> : !data.rows.length ? <div className={s.wrap}><div className={s.empty}>{id ? <>No budget or costs yet. <Link className={s.link} href="/boq">Set the budget from the BOQ</Link></> : 'No projects yet.'}</div></div> : <>
        <Kpis items={[{ label: 'Budget', value: budget, money: true }, { label: 'Spent', value: sum('actual_amount'), money: true, meta: budget ? `${Math.round(sum('actual_amount') / budget * 100)}% of the budget` : undefined }, { label: 'Ordered, not billed yet', value: sum('open_commitment'), money: true }, { label: budget - forecast >= 0 ? 'Budget left' : 'Over the budget', value: Math.abs(budget - forecast), money: true, meta: 'After open orders', tone: budget - forecast >= 0 ? 'positive' : 'negative' }]} />
        {over.length > 0 && <Note tone="bad">{over.length} cost {over.length === 1 ? 'code needs' : 'codes need'} attention: {over.slice(0, 4).map((r) => r.cost_code_name).join(', ')}{over.length > 4 ? ' and others' : ''}.</Note>}
        <ChartCard legend={false} title="Expected cost against budget" note="Money spent plus orders still to be billed. A bar that passes the upright mark is over its budget." series={[{ key: 'value', label: 'Expected' }, { key: 'budget', label: 'Budget' }]} data={chart} format={rupees}><RankBars name="Expected cost against budget by cost code" data={chart} format={shortRupees} target={{ key: 'budget', label: 'Budget' }} /></ChartCard>
        <DataTable label="Cost codes" rows={data.rows.map((r) => ({ ...r, id: r.cost_code_id }))} empty="No cost codes yet."
          tools={(shown) => <button type="button" className={s.btn} disabled={!shown.length} onClick={() => exportToCSV('cost-control', ['Code', 'Name', 'Budget', 'Ordered', 'Spent', 'Open orders', 'Expected cost', 'Left', 'Status'], shown.map((r) => [r.cost_code, r.cost_code_name, n(r.budget_amount), n(r.committed_amount), n(r.actual_amount), n(r.open_commitment), n(r.forecast_amount), n(r.variance_amount), state(r)]))}>Export CSV</button>} cols={[{ label: 'Cost code', cell: (r) => <><b>{r.cost_code}</b> {r.cost_code_name}</> }, { label: 'Budget', right: true, cell: (r) => rupees(r.budget_amount) }, { label: 'Spent', right: true, cell: (r) => rupees(r.actual_amount) }, { label: 'Open orders', right: true, cell: (r) => rupees(r.open_commitment) }, { label: 'Expected', right: true, cell: (r) => rupees(r.forecast_amount) }, { label: 'Left', right: true, cell: (r) => <b>{rupees(r.variance_amount)}</b> }, { label: 'Status', cell: (r) => <StatusBadge status={state(r)} variant={tone(state(r))} /> }]} />
      </>}
    </div>
  );
}
