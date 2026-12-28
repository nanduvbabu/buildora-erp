// Buildora test lab: the project's real migrations running in an in-memory Postgres.
// Nothing here talks to Supabase or to live data.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const MIGRATIONS = fileURLToPath(new URL('../../supabase/migrations/', import.meta.url));

// The parts of Supabase that the migrations rely on.
const SUPABASE_STUB = `
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE, created_at timestamptz DEFAULT now());
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_user::text $$;
CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean);
CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text, owner uuid);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA public, auth, storage TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
`;

export async function createLab({ upTo } = {}) {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  const applied = [];
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    if (upTo && file > upTo) break;
    await db.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));
    applied.push(file);
  }
  const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
  const all = async (sql, params = []) => (await db.query(sql, params)).rows;

  /** Run SQL exactly as a signed-in person would, with row level security on. */
  const as = (authId, sql, params = [], role = 'authenticated') =>
    db.transaction(async (tx) => {
      await tx.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [authId || '']);
      await tx.exec(`SET LOCAL ROLE ${role}`);
      return tx.query(sql, params);
    });

  let n = 0;
  const addUser = async (role, name = role) => {
    n += 1;
    const email = `${name.toLowerCase().replace(/[^a-z]+/g, '.')}.${n}@lab.test`;
    const { id: authId } = await one(`INSERT INTO auth.users (email) VALUES ($1) RETURNING id`, [email]);
    const emp = await one(
      `INSERT INTO employees (name, email, role, department, status, salary) VALUES ($1,$2,$3,'Projects','Active',26000) RETURNING id`,
      [name, email, role]);
    await db.query(`INSERT INTO app_users (employee_id, auth_id, email, role, status) VALUES ($1,$2,$3,$4,'Active')`, [emp.id, authId, email, role]);
    return { authId, employeeId: emp.id, email, role, name };
  };
  return { db, one, all, as, addUser, applied };
}
