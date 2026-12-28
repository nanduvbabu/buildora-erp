import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { cellText, firstBadge, matches } from './gridText';
import { DataTable } from './DataTable';

describe('grid filters', () => {
  it('reads the words of a cell, not its buttons', () => { expect(cellText(<>Asha<br /><small>Head of {2}</small><button>Delete</button></>)).toBe('Asha Head of 2'); expect(cellText(<StatusBadge status="pending_approval" />)).toBe('Pending approval'); });
  it('knows a status cell even with words after it', () => { expect(firstBadge(<><StatusBadge status="Pending" /><small> step 1</small></>)).toBe('Pending'); expect(firstBadge(<>01 Jan 2027 <StatusBadge status="Late" /></>)).toBeNull(); });
  it('compares numbers', () => { expect(matches('₹1,45,000', '>100000', true)).toBe(true); expect(matches('₹1,45,000', '< 1,00,000', true)).toBe(false); expect(matches('₹1,45,000', '145', true)).toBe(true); expect(matches('–', '>0', true)).toBe(false); expect(matches('-₹500', '<0', true)).toBe(true); });
  it('filters, counts, and hands only what is showing to the export', () => {
    const rows = [['A', 'Site', 10], ['B', 'Site', 20], ['C', 'Office', 30]].map(([a, b, c]) => ({ id: a, a, b, c })); let out: unknown[] = [];
    render(<DataTable label="T" rows={rows} empty="None" tools={(x) => { out = x; return null; }} cols={[{ label: 'Name', cell: (r) => r.a }, { label: 'Place', cell: (r) => r.b }, { label: 'Pay', right: true, cell: (r) => r.c }]} />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Filter by Place' }), { target: { value: 'Site' } }); expect(out).toHaveLength(2); fireEvent.change(screen.getByRole('searchbox', { name: 'Filter by Pay' }), { target: { value: '>15' } }); expect(screen.getByText('1 of 3 rows')).toBeInTheDocument(); expect(out).toEqual([rows[1]]);
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' })); expect(out).toHaveLength(3);
  });
});
