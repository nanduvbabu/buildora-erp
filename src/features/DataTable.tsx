'use client';
import { useState, type ReactNode } from 'react';
import { ListFilter, X } from 'lucide-react';
import { cellText, firstBadge, matches } from './gridText';
import type { Row } from './data';
import s from './features.module.css';

export interface Col { label: string; right?: boolean; cell: (r: Row) => ReactNode; /** What to search, when the cell itself is not plain words. */ text?: (r: Row) => string }
interface Props {
  cols: Col[]; rows: Row[]; empty: ReactNode; label: string; onOpen?: (r: Row) => void; loading?: boolean;
  /** Controls that choose what the grid holds, such as the week. Shown on the left of its top line. */
  lead?: ReactNode;
  /** Buttons that work on the rows still showing, such as the export. */
  tools?: (shown: Row[]) => ReactNode;
  /** No filters: short summaries and the lines of one document. */
  plain?: boolean;
}

/** The one table of the app. Every column has its own filter under its name: a list when values repeat, a search box otherwise. */
export function DataTable(p: Props) { return <Grid key={p.label} {...p} />; }

function Grid({ cols, rows, empty, onOpen, label, loading, lead, tools, plain }: Props) {
  const [ask, setAsk] = useState<Record<string, string>>({}); const [open, setOpen] = useState(false);
  const info = cols.map((c) => {
    const cells = rows.map((r) => c.cell(r)); const marks = c.text ? [] : cells.map(firstBadge); const isBadge = marks.length > 0 && marks.every((x) => x !== null);
    const words = c.text ? rows.map(c.text) : isBadge ? (marks as string[]) : cells.map(cellText); const kinds = [...new Set(words)];
    const list = isBadge || !!c.text || (!c.right && !words.some((x) => /^\d{2} \w+ \d{4}/.test(x)) && kinds.length <= 12 && kinds.length < rows.length && kinds.every((x) => x.length < 40));
    return { words, list, kinds: kinds.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), none: words.every((x) => !x.trim()), whole: words.every((x) => /^\d{2} \w+ \d{4}/.test(x) || /^\S{0,16}$/.test(x)) };
  });
  // A choice that no longer exists in the rows is ignored, so a grid never looks empty for a hidden reason.
  const live = info.map((x, i) => { const v = ask[cols[i].label] || ''; return plain || x.none || (x.list && !x.kinds.includes(v)) ? '' : v; }); const on = live.filter((x) => x.trim()).length;
  const shown = on ? rows.filter((_, r) => info.every((x, i) => !live[i] || (x.list ? x.words[r] === live[i] : matches(x.words[r], live[i], !!cols[i].right)))) : rows;
  const clear = on > 0 && <button type="button" className={s.link} onClick={() => setAsk({})}>Clear filters</button>;
  const top = !plain && (rows.length > 0 || lead) && (
    <div className={s.gridBar}>
      <div className={s.group}>{lead}{rows.length > 0 && <span className={s.count} role="status">{on ? `${shown.length} of ${rows.length}` : rows.length} {rows.length === 1 ? 'row' : 'rows'}</span>}{clear}</div>
      <div className={s.group}>{rows.length > 0 && <button type="button" className={`${s.btn} ${s.onPhone}`} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <X size={15} aria-hidden /> : <ListFilter size={15} aria-hidden />} Filters</button>}{tools?.(shown)}</div>
    </div>);
  if (loading || !rows.length) return <div className={s.wrap}>{top}{loading ? <p className={s.empty} role="status">Loading…</p> : <div className={s.empty}>{empty}</div>}</div>;
  return (
    <div className={s.wrap}>
      {top}
      <div className={s.sideways} tabIndex={0} role="region" aria-label={label}>
        <table className={`${s.table} ${s.stack}`}>
          <thead className={open ? s.filtersOn : ''}>
            <tr className={plain ? '' : s.names}>{cols.map((c) => <th key={c.label} scope="col" className={c.right ? s.r : ''}>{c.label}</th>)}</tr>
            {!plain && <tr className={s.filters}>{cols.map((c, i) => { const x = info[i]; const set = (v: string) => setAsk({ ...ask, [c.label]: v }); return <td key={c.label} data-label={c.label}>{x.none ? null
              : x.list ? <select className={s.filter} data-on={live[i] ? 1 : undefined} aria-label={`Filter by ${c.label}`} value={live[i]} onChange={(e) => set(e.target.value)}><option value="">All</option>{x.kinds.filter(Boolean).map((k) => <option key={k} value={k}>{k === '–' ? 'None' : k}</option>)}</select>
                : <input className={s.filter} data-on={live[i] ? 1 : undefined} type="search" aria-label={`Filter by ${c.label}`} placeholder={c.right ? '> or <' : 'Search'} title={c.right ? 'Type a number, or for example >5000 or <100' : undefined} value={live[i]} onChange={(e) => set(e.target.value)} />}</td>; })}</tr>}
          </thead>
          <tbody>{shown.map((r, i) => (
            <tr key={r.id || i} className={onOpen ? s.click : ''} onClick={onOpen ? () => onOpen(r) : undefined}>
              {cols.map((c, j) => <td key={c.label} data-label={c.label} className={c.right ? s.r : info[j].whole ? s.whole : ''}>{j === 0 && onOpen ? <button type="button" className={s.rowBtn} onClick={(e) => { e.stopPropagation(); onOpen(r); }}>{c.cell(r)}</button> : c.cell(r)}</td>)}
            </tr>))}</tbody>
        </table>
        {!shown.length && <div className={s.empty}>Nothing matches these filters.{clear}</div>}
      </div>
    </div>
  );
}
