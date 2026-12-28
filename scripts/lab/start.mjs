// npm run lab : opens Buildora on a sample company at http://localhost:3400. Everything is in memory; live data is never touched.
// Stop with Ctrl+C. Changes are lost when it stops. Add --build after changing the code, --plain for the small company the tests use.
import { spawn, spawnSync } from 'node:child_process'; import { existsSync } from 'node:fs';
const env = { ...process.env, NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54399', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'lab-anon-key', SUPABASE_SERVICE_ROLE_KEY: 'lab-service', NEXT_TELEMETRY_DISABLED: '1', ...(!process.argv.includes('--plain') && { LAB_DEMO: '1' }) };
const next = 'node_modules/next/dist/bin/next';
if (process.argv.includes('--build') || !existsSync('.next/BUILD_ID')) { const b = spawnSync(process.execPath, [next, 'build'], { env, stdio: 'inherit' }); if (b.status) process.exit(b.status); }
const kids = [spawn(process.execPath, ['scripts/lab/server.mjs'], { env, stdio: 'inherit' }), spawn(process.execPath, [next, 'start', '-p', '3400'], { env, stdio: 'inherit' })];
for (const k of kids) k.on('exit', () => { kids.forEach((x) => x.kill()); process.exit(); }); process.on('SIGINT', () => { kids.forEach((x) => x.kill()); process.exit(); });
const people = async () => { for (let i = 0; i < 60; i++) { try { return await (await fetch('http://127.0.0.1:54399/lab/people')).json(); } catch { await new Promise((r) => setTimeout(r, 500)); } } return []; };
console.log('\nSample sign-ins (made-up people, password for all: lab-only)\n' + (await people()).map((p) => `  ${p.role.padEnd(16)} ${p.email}`).join('\n') + '\n\nOpen http://localhost:3400\n');
