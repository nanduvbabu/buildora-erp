import '@testing-library/jest-dom';
import { vi } from 'vitest';
import { createTestSupabaseClient, testDb } from './src/lib/supabase/testDb';

// Configure global jest alias for Vitest test execution compatibility
(globalThis as any).jest = vi;

// The test browser has no matchMedia.
window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as never;

// Set process.env defaults for test execution
process.env.NEXT_PUBLIC_SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://ekgerzqnndvlvncpeyub.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.mock-key';
(process.env as any).NODE_ENV = 'test';

// Reset local integration database before each test
beforeEach(() => {
  testDb.reset();
});

// Configure global mock/spy for @/lib/supabase/client to use local database infrastructure
vi.mock('@/lib/supabase/client', () => {
  const testClient = createTestSupabaseClient(testDb);

  const fromSpy = vi.fn((table: string) => testClient.from(table));

  return {
    supabase: {
      from: fromSpy,
      auth: testClient.auth,
      rpc: vi.fn(async () => ({ data: null, error: null })),
      channel: () => ({ on() { return this; }, subscribe() { return this; }, unsubscribe() {} }),
      removeChannel: vi.fn(),
      db: testDb,
    },
  };
});

// Default mock for AuthContext so page tests render without wrapping in AuthProvider
vi.mock('@/lib/context/AuthContext', () => {
  // One object for every call, as in the app: pages reload their data when the person changes.
  const auth = {
    user: { id: 'test-app-user-id', auth_id: 'test-user-id', employee_id: 'test-emp-id', email: 'admin@buildora.test', role: 'SUPER_ADMIN', status: 'Active', employees: { id: 'test-emp-id', name: 'Test Admin', role: 'Admin' } },
    loading: false, login: vi.fn(), logout: vi.fn(), refreshUser: vi.fn(),
  };
  return { useAuth: () => auth, AuthProvider: ({ children }: { children: React.ReactNode }) => children };
});

// Pages read the address and move about; the test browser has no Next.js router. One router object, so effects do not repeat.
vi.mock('next/navigation', () => {
  const router = { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn() };
  return { usePathname: () => '/', useSearchParams: () => new URLSearchParams(), useParams: () => ({}), useRouter: () => router, redirect: (to: string) => { throw new Error(`redirect ${to}`); } };
});
