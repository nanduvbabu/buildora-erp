// Headless Chrome with its own throw-away profile, driven over the debugging port. Run node with --experimental-websocket on v20.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => fs.existsSync(p));
export const sleep = (t) => new Promise((r) => setTimeout(r, t));
export async function open({ w = 1440, h = 900 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-chrome-')); const port = 9400 + Math.floor(Math.random() * 900);
  const p = spawn(exe, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, `--window-size=${w},${h}`, '--no-first-run', '--mute-audio', 'about:blank'], { stdio: 'ignore' });
  let tab; for (let i = 0; i < 80 && !tab; i++) { await sleep(150); tab = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((t) => t.type === 'page')).catch(() => null); }
  const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  let id = 0; const wait = new Map(); const errs = [], net = [], dialogs = []; const reqs = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data);
    if (d.id) { wait.get(d.id)?.(d.result ?? d.error); wait.delete(d.id); }
    else if (d.method === 'Runtime.exceptionThrown') errs.push(d.params.exceptionDetails.exception?.description?.split('\n')[0] ?? d.params.exceptionDetails.text);
    else if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errs.push(d.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 400));
    else if (d.method === 'Network.requestWillBeSent') reqs.set(d.params.requestId, d.params.request.method + ' ' + d.params.request.url);
    else if (d.method === 'Network.responseReceived') net.push([d.params.response.status, reqs.get(d.params.requestId)]);
    else if (d.method === 'Page.javascriptDialogOpening') { dialogs.push(d.params.message); send('Page.handleJavaScriptDialog', { accept: true, promptText: 'x' }); } };
  const send = (method, params = {}) => new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  for (const x of ['Runtime', 'Page', 'Network']) await send(`${x}.enable`);
  const size = (W, H, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile });
  await size(w, h);
  const run = async (e) => { const r = await send('Runtime.evaluate', { expression: `(async()=>{${e}})()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result?.value; };
  const until = async (e, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await run(`return !!(${e})`).catch(() => false)) return true; await sleep(120); } return false; };
  const go = async (url) => { await send('Page.navigate', { url }); await until('document.readyState==="complete"'); };
  const shot = async (f, full) => fs.writeFileSync(f, Buffer.from((await send('Page.captureScreenshot', { format: 'jpeg', quality: 82, captureBeyondViewport: !!full })).data, 'base64'));
  const close = async () => { send('Browser.close'); await sleep(700); p.kill(); await sleep(200); try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} };
  return { run, until, go, send, size, shot, close, errs, net, dialogs };
}
// Signs in the sample person by placing the lab session where the app expects it.
export async function signIn(c, base, lab, role = 'SUPER_ADMIN') {
  const people = await (await fetch(`${lab}/lab/people`)).json(); const u = people.find((x) => x.role === role);
  const s = await (await fetch(`${lab}/auth/v1/token?grant_type=password`, { method: 'POST', body: JSON.stringify({ email: u.email, password: 'lab-only' }) })).json();
  const row = await (await fetch(`${lab}/rest/v1/app_users?select=*,employees(*)&auth_id=eq.${u.authId}`, { headers: { authorization: `Bearer ${s.access_token}` } })).json();
  await c.go(`${base}/buildora-logo.svg`);
  await c.run(`localStorage.clear(); localStorage.setItem('sandune_auth_user', ${JSON.stringify(JSON.stringify(row[0]))}); localStorage.setItem('sb-127-auth-token', ${JSON.stringify(JSON.stringify(s))});`);
  return { u, row: row[0], token: s.access_token };
}
