import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import UsersPage from './page';
import { fakeAdminUsers } from '@/__tests__/adminUsersServer';
import { getTestDbRows, seedTestDb } from '@/lib/supabase/testDb';

vi.mock('next/navigation', () => ({ usePathname: () => '/settings/users', useSearchParams: () => new URLSearchParams(''), useRouter: () => ({ back: vi.fn(), push: vi.fn() }) }));
beforeEach(() => fakeAdminUsers());

describe('Users', () => {
  it('lists the logins in the database', async () => { render(<UsersPage />); expect(await screen.findByText('john.doe@sandune.com')).toBeInTheDocument(); expect(screen.getByRole('button', { name: 'Sarah Smith' })).toBeInTheDocument(); });
  it('shows an empty list as empty', async () => { seedTestDb('app_users', []); render(<UsersPage />); expect(await screen.findByText('No users yet.')).toBeInTheDocument(); expect(screen.queryByText(/Kebin/)).not.toBeInTheDocument(); });
  it('refuses a short password, then creates the login', async () => {
    render(<UsersPage />); fireEvent.click(screen.getByRole('button', { name: /New user/ })); await screen.findByRole('option', { name: 'Emily Chen' });
    fireEvent.change(screen.getByLabelText('Employee'), { target: { value: getTestDbRows('employees').find((e) => e.name === 'Emily Chen')!.id } }); fireEvent.change(screen.getByLabelText('First password'), { target: { value: 'short' } }); fireEvent.click(screen.getByRole('button', { name: 'Create login' }));
    expect(await screen.findByText('The password needs at least 8 characters')).toBeInTheDocument(); fireEvent.change(screen.getByLabelText('First password'), { target: { value: 'long-enough' } }); fireEvent.click(screen.getByRole('button', { name: 'Create login' }));
    await waitFor(() => expect(getTestDbRows('app_users').some((u) => u.email === 'emily.chen@sandune.com' && u.role === 'VIEWER')).toBe(true));
  });
});
