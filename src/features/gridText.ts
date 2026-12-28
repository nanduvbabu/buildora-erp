import { isValidElement, type ReactNode } from 'react';
import { StatusBadge } from '@/components/ui/StatusBadge';

type Props = { children?: ReactNode; status?: string };
const badge = (v?: string) => { const t = (v || '–').replace(/_/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1); };

/** The words a reader sees in a table cell, so the cell can be searched. Buttons and boxes have none. */
export function cellText(x: ReactNode): string {
  if (x === null || x === undefined || typeof x === 'boolean') return '';
  if (typeof x === 'string' || typeof x === 'number') return String(x);
  if (Array.isArray(x)) return x.map(cellText).join('');
  if (!isValidElement<Props>(x)) return '';
  if (x.type === StatusBadge) return badge(x.props.status);
  if (x.type === 'br') return ' ';
  if (['button', 'input', 'select'].includes(x.type as string)) return '';
  return cellText(x.props.children);
}
/** The status a cell starts with, if it starts with one. */
export function firstBadge(x: ReactNode): string | null {
  if (Array.isArray(x)) return firstBadge(x[0]);
  if (!isValidElement<Props>(x)) return null;
  return x.type === StatusBadge ? badge(x.props.status) : typeof x.type === 'symbol' ? firstBadge(x.props.children) : null;
}

const plain = (v: string) => v.replace(/[₹,\s%]/g, '');
/** Words match anywhere. Numbers also take >, <, >=, <= and =. */
export function matches(cell: string, ask: string, number: boolean) {
  const q = ask.trim().toLowerCase(); if (!q) return true;
  const m = number && q.match(/^(>=|<=|>|<|=)\s*₹?\s*(-?[\d.,]+)$/);
  if (m) { const a = parseFloat(plain(cell)), b = parseFloat(plain(m[2])); if (Number.isNaN(a) || Number.isNaN(b)) return false; return m[1] === '>' ? a > b : m[1] === '<' ? a < b : m[1] === '>=' ? a >= b : m[1] === '<=' ? a <= b : a === b; }
  return cell.toLowerCase().includes(q) || (number && plain(cell).toLowerCase().includes(plain(q)));
}
