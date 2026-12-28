'use client';
import { useId, useState, useSyncExternalStore, type ReactNode } from 'react';
import { BarChart3, Table2 } from 'lucide-react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { InfoTip } from './ui/InfoTip';
import s from './charts.module.css';

export const COLORS = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)'];
const hue = (x: Series, i: number) => COLORS[x.slot ?? i];
/** 12500000 reads as ₹1.25 Cr. */
export const shortRupees = (v: unknown) => { const x = Number(v) || 0; const a = Math.abs(x); const f = (d: number, u: string) => `${x < 0 ? '-' : ''}₹${(a / d).toLocaleString('en-IN', { maximumFractionDigits: a / d >= 100 ? 0 : a / d >= 10 ? 1 : 2 })}${u}`; return a >= 1e7 ? f(1e7, ' Cr') : a >= 1e5 ? f(1e5, ' L') : a >= 1e3 ? f(1e3, 'K') : f(1, ''); };
export interface Series { /** Keeps one colour for the same thing on every page, such as Cost. */ slot?: number; key: string; label: string }
type Point = { label: string } & Record<string, string | number>;
const still = () => () => {};
/** Charts are drawn in the browser only: their size depends on the screen. */
const useBrowser = () => useSyncExternalStore(still, () => true, () => false);

interface CardProps { title: string; /** Plain words about how to read the chart, behind the "i". */ note?: string; series: Series[]; data: Point[]; format?: (v: unknown) => string; action?: ReactNode; empty?: string; legend?: boolean; /** Writes the total, or the latest figure, beside each name. */ totals?: 'sum' | 'last'; brief?: (v: unknown) => string; /** Lets the reader choose how many of the latest points to see. */ range?: { word: string; of: number[] }; children: ReactNode | ((data: Point[]) => ReactNode) }
/** Frame for every chart: title, how to read it, legend with totals, and the same numbers as a table. */
export function ChartCard({ title, note, series, data: all, format = String, brief = format, action, empty = 'Nothing to show yet.', legend = true, totals, range, children }: CardProps) {
  const [table, setTable] = useState(false); const [last, setLast] = useState(range?.of[0] || 0); const id = useId(); const data = last ? all.slice(-last) : all; const none = !data.length || data.every((d) => series.every((x) => !Number(d[x.key])));
  const total = (k: string) => (totals === 'last' ? Number(data[data.length - 1]?.[k]) || 0 : data.reduce((a, d) => a + (Number(d[k]) || 0), 0));
  return (
    <section className={s.card} aria-labelledby={id}>
      <div className={s.head}><div className={s.titleRow}><h2 id={id}>{title}</h2>{note && <InfoTip label={`About ${title}`} text={note} />}</div><div className={s.tools}>
        {range && !table && <div className={s.range} role="group" aria-label="Period">{range.of.map((x) => <button key={x} type="button" className={s.step} aria-pressed={x === last} onClick={() => setLast(x)}>{x} {range.word}</button>)}</div>}
        {action}{!none && <button type="button" className={s.toggle} aria-pressed={table} aria-label={table ? 'Show chart' : 'Show table'} title={table ? 'Show chart' : 'Show as a table'} onClick={() => setTable(!table)}>{table ? <BarChart3 size={16} aria-hidden /> : <Table2 size={16} aria-hidden />}</button>}</div></div>
      {!none && !table && (legend ? series.length > 1 && <ul className={s.legend}>{series.map((x, i) => <li key={x.key}><i style={{ background: hue(x, i) }} /><span>{x.label}</span>{totals && <b title={format(total(x.key))}>{brief(total(x.key))}</b>}</li>)}</ul>
        : series.length === 2 && <ul className={s.legend}><li><i style={{ background: hue(series[0], 0) }} />{series[0].label}</li><li><u />{series[1].label}</li></ul>)}
      {none ? <p className={s.empty}>{empty}</p> : table ? <div className={s.scroll}><table className={s.table}><thead><tr><th scope="col">Name</th>{series.map((x) => <th key={x.key} scope="col">{x.label}</th>)}</tr></thead><tbody>{data.map((d) => <tr key={d.label}><th scope="row">{d.label}</th>{series.map((x) => <td key={x.key}>{format(d[x.key])}</td>)}</tr>)}</tbody></table></div> : typeof children === 'function' ? children(data) : children}
    </section>
  );
}
function Tip({ active, payload, label, format, series }: { active?: boolean; payload?: { dataKey?: string | number; value?: unknown }[]; label?: string | number; format: (v: unknown) => string; series: Series[] }) {
  if (!active || !payload?.length) return null;
  return <div className={s.tip}><b>{label}</b>{series.map((x, i) => { const p = payload.find((q) => q.dataKey === x.key); return p ? <span key={x.key}><i style={{ background: hue(x, i) }} />{x.label}<em>{format(p.value)}</em></span> : null; })}</div>;
}
interface PlotProps { data: Point[]; series: Series[]; format: (v: unknown) => string; axis?: (v: unknown) => string; height?: number; name: string; whole?: boolean }
const axisText = { fill: 'var(--text-secondary)', fontSize: 12 };
const yAxis = { tickLine: false, axisLine: false, tick: axisText, width: 58, tickCount: 5 } as const;

/** Bars side by side: amounts per month. */
export function Bars({ data, series, format, axis = format, height = 250, name, whole, stacked }: PlotProps & { stacked?: boolean }) {
  if (!useBrowser()) return <div style={{ height }} />;
  return <div style={{ height }} role="img" aria-label={name}><ResponsiveContainer width="100%" height="100%"><BarChart data={data} barGap={3} barCategoryGap="26%" margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
    <CartesianGrid vertical={false} stroke="var(--c-grid)" /><XAxis dataKey="label" tickLine={false} axisLine={{ stroke: 'var(--c-grid)' }} tick={axisText} tickMargin={8} minTickGap={8} /><YAxis {...yAxis} tickFormatter={(v) => axis(v)} allowDecimals={!whole} />
    <Tooltip cursor={{ fill: 'var(--bg-hover)' }} content={<Tip format={format} series={series} />} isAnimationActive={false} />
    {series.map((x, i) => <Bar key={x.key} dataKey={x.key} fill={hue(x, i)} stackId={stacked ? 'a' : undefined} stroke={stacked ? 'var(--bg-secondary)' : undefined} strokeWidth={stacked ? 2 : 0} radius={stacked && i < series.length - 1 ? 0 : [5, 5, 0, 0]} maxBarSize={stacked ? 28 : 24} isAnimationActive={false} />)}
  </BarChart></ResponsiveContainer></div>;
}
/** Lines with a soft fill: an amount that moves over time. `zero` marks the line below which money runs out. */
export function Lines({ data, series, format, axis = format, height = 250, name, whole, zero }: PlotProps & { zero?: boolean }) {
  const id = useId().replace(/[^\w]/g, ''); if (!useBrowser()) return <div style={{ height }} />;
  return <div style={{ height }} role="img" aria-label={name}><ResponsiveContainer width="100%" height="100%"><AreaChart data={data} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
    <defs>{series.map((x, i) => <linearGradient key={x.key} id={`${id}${i}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={hue(x, i)} stopOpacity={0.22} /><stop offset="1" stopColor={hue(x, i)} stopOpacity={0.02} /></linearGradient>)}</defs>
    <CartesianGrid vertical={false} stroke="var(--c-grid)" /><XAxis dataKey="label" tickLine={false} axisLine={{ stroke: 'var(--c-grid)' }} tick={axisText} tickMargin={8} minTickGap={18} /><YAxis {...yAxis} tickFormatter={(v) => axis(v)} allowDecimals={!whole} />
    <Tooltip cursor={{ stroke: 'var(--border-hover)' }} content={<Tip format={format} series={series} />} isAnimationActive={false} />
    {zero && <ReferenceLine y={0} stroke="var(--danger-solid)" strokeWidth={1.5} />}
    {series.map((x, i) => <Area key={x.key} dataKey={x.key} type="monotone" stroke={hue(x, i)} strokeWidth={2.5} fill={`url(#${id}${i})`} dot={false} activeDot={{ r: 5, stroke: 'var(--bg-secondary)', strokeWidth: 2 }} isAnimationActive={false} />)}
  </AreaChart></ResponsiveContainer></div>;
}
/** Names down the side with one bar each, and the value written at the end. A mark shows the target. */
export function RankBars({ data, format, name, series = [{ key: 'value', label: 'Amount' }], target }: { data: Point[]; format: (v: unknown) => string; name: string; series?: Series[]; target?: Series }) {
  const max = Math.max(1, ...data.flatMap((d) => [...series, ...(target ? [target] : [])].map((x) => Number(d[x.key]) || 0)));
  return (
    <ul className={s.rank} aria-label={name}>{data.map((d) => { const over = target && Number(d[series[0].key]) > Number(d[target.key]) + 0.5; return (
      <li key={d.label} title={`${d.label}: ${series.map((x) => `${x.label} ${format(d[x.key])}`).join(', ')}${target ? `, ${target.label} ${format(d[target.key])}` : ''}`}>
        <div className={s.rankTop}><span>{d.label}</span><b>{format(d[series[0].key])}{target && <small> of {format(d[target.key])}{over ? ' (over)' : ''}</small>}</b></div>
        <div className={s.track}>{series.map((x, i) => <i key={x.key} style={{ width: `${Math.max(0, Number(d[x.key]) || 0) / max * 100}%`, background: over ? 'var(--danger-solid)' : hue(x, i) }} />)}{target && Number(d[target.key]) > 0 && <u style={{ left: `calc(${Number(d[target.key]) / max * 100}% - 2px)` }} />}</div>
      </li>); })}</ul>
  );
}
/** A ring cut into shares, with the total in the middle and every share named and counted beside it. */
export function Shares({ data, name, format = String, tones }: { data: { label: string; value: number }[]; name: string; format?: (v: unknown) => string; tones?: string[] }) {
  const total = data.reduce((a, d) => a + d.value, 0); const color = (i: number) => tones?.[i] || COLORS[i] || 'var(--text-secondary)';
  if (!total) return <p className={s.empty}>Nothing to show yet.</p>;
  const R = 42, round = 2 * Math.PI * R; const parts = data.map((d, i) => ({ ...d, i, from: data.slice(0, i).reduce((a, x) => a + x.value, 0) / total, size: d.value / total })).filter((d) => d.value > 0);
  return <div className={s.shares}><svg viewBox="0 0 110 110" role="img" aria-label={`${name}: ${data.map((d) => `${d.label} ${format(d.value)}`).join(', ')}`}>{parts.map((d) => <circle key={d.label} cx="55" cy="55" r={R} fill="none" stroke={color(d.i)} strokeWidth="14" strokeDasharray={`${Math.max(1, d.size * round - (parts.length > 1 ? 2 : 0))} ${round}`} strokeDashoffset={-d.from * round} transform="rotate(-90 55 55)"><title>{`${d.label}: ${format(d.value)}`}</title></circle>)}<text x="55" y="55" textAnchor="middle" className={s.big}>{format(total)}</text><text x="55" y="67" textAnchor="middle" className={s.of}>total</text></svg>
    <ul>{data.map((d, i) => <li key={d.label}><i style={{ background: color(i) }} /><span>{d.label}</span><b>{format(d.value)}</b><small>{Math.round(d.value / total * 100)}%</small></li>)}</ul></div>;
}
