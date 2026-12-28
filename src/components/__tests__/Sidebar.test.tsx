import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Sidebar } from '../Sidebar';

vi.mock('next/navigation', () => ({ usePathname: () => '/billing', useRouter: () => ({ push: vi.fn() }) }));

describe('Sidebar', () => {
  beforeEach(() => localStorage.clear());
  it('shows the name and the groups', async () => {
    render(<Sidebar />);
    expect(screen.getByText('Buildora ERP')).toBeInTheDocument();
    for (const g of ['Overview', 'Projects', 'Commercial', 'Purchasing & stores', 'People', 'Finance']) expect(await screen.findByRole('button', { name: g })).toBeInTheDocument();
  });
  it('marks the page you are on', async () => { render(<Sidebar />); expect(await screen.findByRole('link', { name: 'Client billing' })).toHaveAttribute('aria-current', 'page'); });
  it('opens and closes a group', async () => {
    render(<Sidebar />); const people = await screen.findByRole('button', { name: 'People' }); const was = people.getAttribute('aria-expanded');
    fireEvent.click(people); expect(people.getAttribute('aria-expanded')).not.toBe(was);
  });
});
