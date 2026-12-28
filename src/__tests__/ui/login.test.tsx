import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import LoginPage from '@/app/login/page';

// Mock next/navigation
const mockPush = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    back: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    forward: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => '/login',
}));

vi.mock('next/font/google', () => ({ Google_Sans: () => ({ className: 'font', variable: 'font' }) }));

// Mock AuthContext hook
const mockUseAuth = vi.fn();
vi.mock('@/lib/context/AuthContext', () => ({
  useAuth: (...args: any[]) => mockUseAuth(...args),
}));

describe('LoginPage UI Component & Interaction Unit Tests', () => {
  let mockLogin: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    mockLogin = vi.fn();
    mockUseAuth.mockReturnValue({
      user: null,
      loading: false,
      login: mockLogin,
      logout: vi.fn(),
    });
  });

  it('renders login card, header, input fields, and submit button', () => {
    render(<LoginPage />);

    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.getByText('Sign in to continue')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Email')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Password')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /sign in/i })).toBeInTheDocument();
  });

  it('updates email and password input values when user types', async () => {
    const user = userEvent.setup();
    render(<LoginPage />);

    const emailInput = screen.getByPlaceholderText('Email') as HTMLInputElement;
    const passwordInput = screen.getByPlaceholderText('Password') as HTMLInputElement;

    await user.type(emailInput, 'john.doe@example.test');
    await user.type(passwordInput, 'secret123');

    expect(emailInput.value).toBe('john.doe@example.test');
    expect(passwordInput.value).toBe('secret123');
  });

  it('triggers login context function with entered credentials on form submission', async () => {
    mockLogin.mockResolvedValueOnce(undefined);
    render(<LoginPage />);

    const emailInput = screen.getByPlaceholderText('Email');
    const passwordInput = screen.getByPlaceholderText('Password');
    const submitButton = screen.getByRole('button', { name: /sign in/i });

    fireEvent.change(emailInput, { target: { value: 'sarah.smith@example.test' } });
    fireEvent.change(passwordInput, { target: { value: 'password123' } });
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith('sarah.smith@example.test', 'password123', expect.anything());
    });
  });

  it('renders error alert message when login attempt fails', async () => {
    mockLogin.mockRejectedValueOnce(new Error('User not found. Please check your email.'));
    render(<LoginPage />);

    const emailInput = screen.getByPlaceholderText('Email');
    const submitButton = screen.getByRole('button', { name: /sign in/i });

    fireEvent.change(emailInput, { target: { value: 'invalid@example.test' } });
    fireEvent.change(screen.getByPlaceholderText('Password'), { target: { value: 'whatever1' } });
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(screen.getByText('User not found. Please check your email.')).toBeInTheDocument();
    });
  });

  it('handles loading state during form submission and disables inputs', async () => {
    let resolveLogin: () => void;
    const pendingPromise = new Promise<void>((resolve) => {
      resolveLogin = resolve;
    });
    mockLogin.mockImplementationOnce(() => pendingPromise);

    render(<LoginPage />);

    const emailInput = screen.getByPlaceholderText('Email');
    const passwordInput = screen.getByPlaceholderText('Password');
    const submitButton = screen.getByRole('button', { name: /sign in/i });

    fireEvent.change(emailInput, { target: { value: 'john.doe@example.test' } });
    fireEvent.change(passwordInput, { target: { value: 'whatever1' } });
    fireEvent.click(submitButton);

    expect(screen.getByRole('button', { name: /signing in/i })).toBeDisabled();
    expect(emailInput).toBeDisabled();
    expect(passwordInput).toBeDisabled();

    // Clean up pending promise
    resolveLogin!();
  });
});
