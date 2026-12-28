import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Page from './page';
import { getTestDbRows, seedTestDb } from '@/lib/supabase/testDb';
import { supabase } from '@/lib/supabase/client';

const push = vi.fn(); let address = ''; const router = { back: vi.fn(), replace: vi.fn(), push: (x: string) => push(x) };
vi.mock('next/navigation', () => ({ usePathname: () => '/employees', useSearchParams: () => new URLSearchParams(address), useRouter: () => router }));
beforeEach(() => { push.mockClear(); seedTestDb('departments', [{ id: 'd1', name: 'Site' }]); seedTestDb('job_roles', [{ id: 'j1', name: 'Site Supervisor', department_id: 'd1' }]); seedTestDb('employee_pay', []); });

describe('Employees', () => {
  it('lists the people in the database', async () => { render(<Page />); expect(await screen.findByRole('button', { name: 'John Doe' })).toBeInTheDocument(); expect(screen.getByText('EMP-001')).toBeInTheDocument(); });
  it('never shows made-up people when there are none', async () => { seedTestDb('employees', []); render(<Page />); expect(await screen.findByText('No employees yet.')).toBeInTheDocument(); });
  it('says so when the list cannot be read', async () => {
    const real = vi.mocked(supabase.from).getMockImplementation()!;
    vi.mocked(supabase.from).mockImplementation(((t: string) => (t === 'employees' ? { select: () => ({ order: async () => ({ data: null, error: { message: 'Failed to fetch' } }) }) } : real(t))) as never);
    try { render(<Page />); expect(await screen.findByRole('alert')).toBeInTheDocument(); expect(screen.queryByText('John Doe')).not.toBeInTheDocument(); } finally { vi.mocked(supabase.from).mockImplementation(real); }
  });
  it('searches', async () => { render(<Page />); await screen.findByText('John Doe'); fireEvent.change(screen.getByRole('searchbox', { name: 'Filter by Name' }), { target: { value: 'sarah' } }); expect(screen.getByText('Sarah Smith')).toBeInTheDocument(); expect(screen.queryByText('John Doe')).not.toBeInTheDocument(); });
});

describe('New employee', () => {
  beforeEach(() => { address = 'new=1'; }); afterEach(() => { address = ''; });
  it('asks for what is missing', async () => { render(<Page />); fireEvent.click(await screen.findByRole('button', { name: 'Add employee' })); expect(await screen.findByText('Enter the full name')).toBeInTheDocument(); expect(screen.getByText('Choose the job title')).toBeInTheDocument(); expect(push).not.toHaveBeenCalled(); });
  it('saves the person, and the salary in its own table', async () => {
    render(<Page />); await screen.findByRole('option', { name: 'Site Supervisor' });
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Carlos Mendez' } }); fireEvent.change(screen.getByLabelText('Job title'), { target: { value: 'Site Supervisor' } }); fireEvent.change(screen.getByLabelText('Monthly salary (₹)'), { target: { value: '32000' } }); fireEvent.click(screen.getByRole('button', { name: 'Add employee' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument()); const e = getTestDbRows('employees').find((x) => x.name === 'Carlos Mendez')!; expect(e).toMatchObject({ role: 'Site Supervisor', status: 'Active' }); expect(e.salary).toBeUndefined(); expect(getTestDbRows('employee_pay')).toMatchObject([{ employee_id: e.id, salary: 32000 }]);
  });
});
