import { vi } from 'vitest';
import { testDb } from '@/lib/supabase/testDb';

/** Stands in for /api/admin/users. The real route is tested against a real database in scripts/lab/hub-db. */
export function fakeAdminUsers() {
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: { method: string; headers: Record<string, string>; body: string }) => {
    const b = JSON.parse(init.body); const rows = testDb.getTable('app_users'); const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (!init.headers.Authorization?.startsWith('Bearer local-')) return reply({ error: 'Sign in again.' }, 401);
    if (init.method === 'POST') { const { password: _p, role_name, ...u } = b; void _p; const user = { id: `user-${rows.length + 1}`, role: role_name, created_at: new Date().toISOString(), ...u }; rows.push(user); return reply({ user }); }
    const i = rows.findIndex((r) => r.id === b.app_user_id); if (i < 0) return reply({ error: 'This user does not exist.' }, 404);
    if (init.method === 'DELETE') rows.splice(i, 1); else { const { app_user_id: _i, role_name, password: _q, ...u } = b; void _i; void _q; Object.assign(rows[i], u, role_name ? { role: role_name } : {}); }
    return reply({ ok: true });
  }));
}
