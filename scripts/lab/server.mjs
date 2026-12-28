// Local stand-in for Supabase (REST + sign-in) on top of the test lab database.
// Row level security is enforced for real. Data lives in memory and disappears when the process stops.
//   node scripts/lab/server.mjs            -> http://127.0.0.1:54399 with sample data
import fs from 'node:fs';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { createLab } from './db.mjs';
import { seed } from './seed.mjs';
import { demo } from './demo.mjs';

const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;

function splitTop(s) {
  const out = []; let d = 0, cur = '', quoted = false;
  for (const ch of s) {
    if (ch === '"') quoted = !quoted;
    if (!quoted && ch === '(') d++;
    if (!quoted && ch === ')') d--;
    if (ch === ',' && d === 0 && !quoted) { out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur) out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}
class ApiError extends Error { constructor(status, code, message, extra = {}) { super(message); this.status = status; this.body = { code, message, details: null, hint: null, ...extra }; } }

export async function startServer({ port = 54399, lab: given, withSeed = true, quiet = false, upTo } = {}) {
  const lab = given || (await createLab({ upTo }));
  const people = withSeed ? await seed(lab) : [];
  if (withSeed && process.env.LAB_DEMO) { people.features = [...fs.readFileSync('src/features/registry.ts', 'utf8').matchAll(/\bid: '([a-z-]+)'/g)].map((m) => m[1]); await demo(lab, people); }
  const fks = await lab.all(`SELECT c.conname, c.conrelid::regclass::text src, a.attname col, c.confrelid::regclass::text dst, b.attname ref
    FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1]
    JOIN pg_attribute b ON b.attrelid=c.confrelid AND b.attnum=c.confkey[1] WHERE c.contype='f'`);
  const cols = {};
  for (const r of await lab.all(`SELECT table_name t, column_name c, data_type d FROM information_schema.columns WHERE table_schema='public'`)) (cols[r.t] ||= {})[r.c] = r.d;
  let alias = 0;

  function embed(table, me, item) {
    const m = item.match(/^(?:([\w]+):)?([\w]+)(?:!([\w]+))?(?:!(?:inner|left))?\(([\s\S]*)\)$/);
    const [, as, target, hint, inner] = m;
    let rel = fks.filter((f) => (f.src === table && (f.dst === target || f.col === target)) || (f.dst === table && f.src === target));
    if (hint && hint !== 'inner') rel = rel.filter((f) => f.conname === hint || f.col === hint);
    if (!rel.length) throw new ApiError(400, 'PGRST200', `Could not find a relationship between '${table}' and '${target}' in the schema cache`);
    if (rel.length > 1) throw new ApiError(300, 'PGRST201', `Could not embed because more than one relationship was found for '${table}' and '${target}'`);
    const f = rel[0]; const one = f.src === table; const other = one ? f.dst : f.src; const a = `e${++alias}`;
    const body = `SELECT ${selectList(other, a, inner)} FROM public.${q(other)} ${a} WHERE ${one ? `${a}.${q(f.ref)}=${me}.${q(f.col)}` : `${a}.${q(f.col)}=${me}.${q(f.ref)}`}`;
    return `(SELECT ${one ? 'row_to_json(x)' : `coalesce(json_agg(x),'[]'::json)`} FROM (${body}) x) AS ${q(as || target)}`;
  }
  const col = (table, name) => { if (!cols[table]?.[name]) throw new ApiError(400, '42703', `column ${table}.${name} does not exist`); return q(name); };
  function selectList(table, me, sel) {
    return splitTop(sel || '*').map((it) => {
      if (it === '*') return `${me}.*`;
      if (it.includes('(')) return embed(table, me, it);
      const [a, b] = it.includes(':') ? it.split(':') : [null, it];
      return `${me}.${col(table, b)}${a ? ` AS ${q(a)}` : ''}`;
    }).join(', ');
  }
  function cond(table, name, expr) {
    let neg = false; if (expr.startsWith('not.')) { neg = true; expr = expr.slice(4); }
    const i = expr.indexOf('.'); const op = expr.slice(0, i); let v = expr.slice(i + 1); const c = `t.${col(table, name)}`;
    const cast = cols[table][name] === 'USER-DEFINED' ? '' : `::${cols[table][name] === 'ARRAY' ? 'text[]' : cols[table][name]}`;
    const ops = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };
    let sql;
    if (ops[op]) sql = `${c} ${ops[op]} ${lit(v)}${cast}`;
    else if (op === 'is') sql = `${c} IS ${{ null: 'NULL', true: 'TRUE', false: 'FALSE' }[v]}`;
    else if (op === 'in') sql = `${c} IN (${splitTop(v.slice(1, -1)).map((x) => lit(x.replace(/^"|"$/g, '')) + cast).join(',') || 'NULL'})`;
    else if (op === 'ilike' || op === 'like') sql = `${c}::text ${op} ${lit(v.replace(/\*/g, '%'))}`;
    else throw new ApiError(400, 'PGRST100', `lab: operator ${op} not supported`);
    return neg ? `NOT (${sql})` : sql;
  }
  function where(table, params) {
    const w = [];
    for (const [k, v] of params) {
      if (['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].includes(k)) continue;
      if (k === 'or') w.push('(' + splitTop(v.slice(1, -1)).map((p) => { const i = p.indexOf('.'); return cond(table, p.slice(0, i), p.slice(i + 1)); }).join(' OR ') + ')');
      else w.push(cond(table, k, v));
    }
    return w.length ? ` WHERE ${w.join(' AND ')}` : '';
  }
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const session = (u) => {
    const exp = Math.floor(Date.now() / 1000) + 86400;
    const user = { id: u.authId, aud: 'authenticated', role: 'authenticated', email: u.email, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
    return { access_token: `${enc({ alg: 'HS256', typ: 'JWT' })}.${enc({ sub: u.authId, email: u.email, role: 'authenticated', exp })}.lab`, token_type: 'bearer', expires_in: 86400, expires_at: exp, refresh_token: u.authId, user };
  };
  const who = (req) => { if (req.headers.authorization === 'Bearer lab-service') return { sub: null, role: 'service_role' }; try { const p = JSON.parse(Buffer.from((req.headers.authorization || '').split('.')[1], 'base64url')); return p.sub ? { sub: p.sub, role: 'authenticated' } : { sub: null, role: p.role === 'service_role' ? 'service_role' : 'anon' }; } catch { return { sub: null, role: 'anon' }; } };
  const log = [];

  async function rest(req, url, body) {
    const me = who(req); const path = url.pathname.slice('/rest/v1/'.length); const prefer = req.headers.prefer || ''; const params = [...url.searchParams];
    if (path.startsWith('rpc/')) {
      const a = body || {}; const keys = Object.keys(a);
      const r = await lab.as(me.sub, `SELECT to_json(public.${q(path.slice(4))}(${keys.map((k, i) => `${q(k)} => $${i + 1}`).join(',')})) v`, keys.map((k) => a[k]), me.role);
      return { status: 200, body: r.rows[0]?.v };
    }
    const table = path; if (!cols[table]) throw new ApiError(404, 'PGRST205', `Could not find the table 'public.${table}' in the schema cache`);
    const sel = url.searchParams.get('select') || '*'; const single = (req.headers.accept || '').includes('vnd.pgrst.object');
    let sql, count = null;
    const json = (inner) => `SELECT coalesce(json_agg(r),'[]'::json) j FROM (${inner}) r`;
    if (req.method === 'GET' || req.method === 'HEAD') {
      const order = url.searchParams.get('order'); const w = where(table, params);
      const o = order ? ' ORDER BY ' + splitTop(order).map((p) => { const [c, ...f] = p.split('.'); return `t.${col(table, c)} ${f.includes('desc') ? 'DESC' : 'ASC'} ${f.includes('nullsfirst') ? 'NULLS FIRST' : f.includes('nullslast') ? 'NULLS LAST' : ''}`; }).join(',') : '';
      const range = `${url.searchParams.get('limit') ? ` LIMIT ${+url.searchParams.get('limit')}` : ' LIMIT 1000'}${url.searchParams.get('offset') ? ` OFFSET ${+url.searchParams.get('offset')}` : ''}`;
      if (prefer.includes('count=')) count = (await lab.as(me.sub, `SELECT count(*)::int n FROM public.${q(table)} t${w}`, [], me.role)).rows[0].n;
      sql = json(`SELECT ${selectList(table, 't', sel)} FROM public.${q(table)} t${w}${o}${range}`);
    } else {
      let dml;
      if (req.method === 'POST') {
        const rows = Array.isArray(body) ? body : [body]; const names = [...new Set(rows.flatMap(Object.keys))]; names.forEach((n) => col(table, n));
        const vals = rows.map((r) => '(' + names.map((n) => (r[n] === undefined ? 'DEFAULT' : r[n] === null ? 'NULL' : typeof r[n] === 'object' ? (Array.isArray(r[n]) && cols[table][n] === 'ARRAY' ? `ARRAY[${r[n].map(lit).join(',')}]::text[]` : lit(JSON.stringify(r[n]))) : lit(r[n]))).join(',') + ')').join(',');
        dml = `INSERT INTO public.${q(table)} (${names.map(q).join(',')}) VALUES ${vals}`;
        if (prefer.includes('merge-duplicates')) { const c = (url.searchParams.get('on_conflict') || 'id').split(',').map((s) => s.trim()); dml += ` ON CONFLICT (${c.map(q).join(',')}) DO UPDATE SET ${names.map((n) => `${q(n)}=EXCLUDED.${q(n)}`).join(',')}`; }
      } else if (req.method === 'PATCH') {
        const e = Object.entries(body); const w = where(table, params);
        dml = `UPDATE public.${q(table)} t SET ${e.map(([k, v]) => `${col(table, k)}=${v === null ? 'NULL' : typeof v === 'object' ? (cols[table][k] === 'ARRAY' ? `ARRAY[${v.map(lit).join(',')}]::text[]` : lit(JSON.stringify(v))) : lit(v)}`).join(',')}${w}`;
      } else if (req.method === 'DELETE') dml = `DELETE FROM public.${q(table)} t${where(table, params)}`;
      if (!prefer.includes('return=representation')) { await lab.as(me.sub, dml, [], me.role); return { status: 204 }; }
      const src = `m${++alias}`; sql = `WITH ${src} AS (${dml} RETURNING *) ${json(`SELECT ${selectList(table, 't', sel)} FROM ${src} t`)}`;
    }
    const rows = (await lab.as(me.sub, sql, [], me.role)).rows[0].j;
    const headers = { 'content-range': `${rows.length ? `0-${rows.length - 1}` : '*'}/${count ?? '*'}` };
    if (single) { if (rows.length !== 1) throw new ApiError(406, 'PGRST116', 'Cannot coerce the result to a single JSON object', { details: `The result contains ${rows.length} rows` }); return { status: 200, body: rows[0], headers }; }
    return { status: req.method === 'POST' ? 201 : 200, body: rows, headers };
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'); const chunks = []; for await (const c of req) chunks.push(c);
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
    const send = (status, body, headers = {}) => { res.writeHead(status, { ...cors, 'content-type': 'application/json', ...headers }); res.end(req.method === 'HEAD' || body === undefined ? undefined : JSON.stringify(body)); };
    if (req.method === 'OPTIONS') return send(200);
    try {
      let body; try { body = JSON.parse(Buffer.concat(chunks).toString() || 'null'); } catch { body = null; }
      const p = url.pathname;
      if (p.startsWith('/rest/v1/')) { const r = await rest(req, url, body); return send(r.status, r.body, r.headers); }
      if (p === '/auth/v1/token') { const u = people.find((x) => (body.email ? x.email === body.email : x.authId === body.refresh_token)); return u && (!body.email || body.password === (u.password || 'lab-only')) ? send(200, session(u)) : send(400, { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials' }); }
      if (p === '/auth/v1/user' && req.method !== 'PUT') { const u = people.find((x) => x.authId === who(req).sub); return u ? send(200, session(u).user) : send(401, { msg: 'no session' }); }
      // Making logins: only with the server key, as on Supabase.
      if (p.startsWith('/auth/v1/admin/users')) {
        if (who(req).role !== 'service_role') return send(401, { msg: 'This endpoint requires a valid Bearer token' }); const id = p.split('/')[5];
        if (req.method === 'POST') { if (people.some((x) => x.email === body.email)) return send(422, { code: 'email_exists', msg: 'A user with this email address has already been registered' }); const a = await lab.one('INSERT INTO auth.users (email) VALUES ($1) RETURNING id', [body.email]); const u = { authId: a.id, email: body.email, password: body.password, role: '', name: body.email }; people.push(u); return send(200, { id: a.id, email: body.email, aud: 'authenticated', role: 'authenticated', created_at: new Date().toISOString() }); }
        const u = people.find((x) => x.authId === id); if (!u) return send(404, { msg: 'User not found' });
        if (req.method === 'PUT') { if (body.password) u.password = body.password; return send(200, { id, email: u.email }); }
        if (req.method === 'DELETE') { await lab.db.query('DELETE FROM auth.users WHERE id=$1', [id]); people.splice(people.indexOf(u), 1); return send(200, {}); }
      }
      if (p === '/auth/v1/user' && req.method === 'PUT') { const u = people.find((x) => x.authId === who(req).sub); if (!u) return send(401, { msg: 'no session' }); if (body.password) u.password = body.password; return send(200, session(u).user); }
      if (p === '/auth/v1/logout') return send(204);
      if (p === '/lab/people') return send(200, people);
      if (p === '/lab/errors') return send(200, log);
      if (p.startsWith('/storage/')) return send(200, { Key: p, Id: 'lab' });
      return send(404, { message: 'lab: not implemented ' + p });
    } catch (e) {
      const status = e.status || (e.code === '42501' ? 403 : e.code === '23505' ? 409 : 400);
      const out = e.body || { code: e.code, message: e.message, details: e.detail || null, hint: e.hint || null };
      log.push({ method: req.method, url: decodeURIComponent(req.url), ...out }); if (!quiet) console.log(req.method, decodeURIComponent(req.url), '->', status, out.message);
      return send(status, out);
    }
  });
  await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
  return { lab, people, server, url: `http://127.0.0.1:${server.address().port}`, session, log, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) { const s = await startServer(); console.log(`lab ready on ${s.url}`); }
