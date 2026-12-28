// Opens every page of the app on desktop and phone and records faults. node --experimental-websocket scripts/lab/pages.mjs [part/parts] [outDir]
import fs from 'node:fs'; import path from 'node:path'; import { open, signIn, sleep } from './chrome.mjs';
const [part, parts] = (process.argv[2] || '1/1').split('/').map(Number); const out = process.argv[3] || 'scripts/lab/out'; fs.mkdirSync(out, { recursive: true });
const base = process.env.APP || 'http://localhost:3400', lab = 'http://127.0.0.1:54399';
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name === 'page.tsx' ? [d] : []));
const routes = process.env.ROUTES?.split(',') || walk('src/app').map((d) => '/' + path.relative('src/app', d).replace(/\\/g, '/')).filter((r) => r !== '/login' && !r.includes('[')).sort();
const c = await open(); const me = await signIn(c, base, lab, process.env.ROLE); const h = { headers: { authorization: `Bearer ${me.token}` } }; if (process.env.DARK) await c.run(`localStorage.setItem('buildora.theme','dark')`);
if (!process.env.ROUTES) { routes.push(`/projects/${(await (await fetch(lab + '/rest/v1/projects?select=id&limit=1', h)).json())[0].id}`, `/employees/${me.row.employee_id}`); }
const PROBE = `const vis=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'};
const M=document.querySelector('main')||document.body; const q=s=>[...M.querySelectorAll(s)].filter(vis);
const named=e=>!!(e.labels?.length||e.getAttribute('aria-label')||e.getAttribute('aria-labelledby')||e.title);
const lum=c=>{const a=c.map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4});return .2126*a[0]+.7152*a[1]+.0722*a[2]};
const rgb=s=>{const m=s.match(/[\\d.]+/g)?.map(Number);return m?[m[0],m[1],m[2],m[3]??1]:[0,0,0,0]};
const bg=e=>{const st=[];for(;e;e=e.parentElement){const b=getComputedStyle(e);if(b.backgroundImage.includes('gradient')&&e!==document.body)return null;const c=rgb(b.backgroundColor);if(c[3]>0){st.push(c);if(c[3]===1)break}}let r=[11,17,32];for(const c of st.reverse())r=r.map((v,i)=>v*(1-c[3])+c[i]*c[3]);return r};
const low=[];for(const e of q('*')){const t=[...e.childNodes].filter(n=>n.nodeType===3&&n.textContent.trim()).map(n=>n.textContent.trim()).join(' ');if(!t||e.disabled)continue;const b=bg(e);if(!b)continue;const s=getComputedStyle(e),f=rgb(s.color),fg=f.slice(0,3).map((v,i)=>v*f[3]+b[i]*(1-f[3]));const a=lum(fg),z=lum(b),k=(Math.max(a,z)+.05)/(Math.min(a,z)+.05);const big=parseFloat(s.fontSize)>=24||(parseFloat(s.fontSize)>=18.66&&+s.fontWeight>=700);if(k<(big?3:4.5))low.push([t.slice(0,30),+k.toFixed(2)])}
const inp=q('input:not([type=hidden]),select,textarea');
const clip=q('*').filter(e=>{const r=e.getBoundingClientRect();if(r.right<=innerWidth+2)return false;for(let p=e.parentElement;p;p=p.parentElement){if(/auto|scroll/.test(getComputedStyle(p).overflowX)&&p!==document.body&&p!==document.documentElement)return false}return true});
return {cut:clip.length,cutEx:clip.slice(0,2).map(e=>e.innerText?.slice(0,40)),h1:document.querySelectorAll('h1').length,title:document.title,overflow:document.documentElement.scrollWidth-innerWidth,inputs:inp.length,noLabel:inp.filter(e=>!named(e)).length,noName:q('button,a').filter(e=>!e.innerText.trim()&&!named(e)&&!e.querySelector('img[alt]:not([alt=""])')).length,inline:M.querySelectorAll('[style]').length,small:q('button,a,input,select').filter(e=>{const r=e.getBoundingClientRect();return r.height<24||r.width<24}).length,low:low.length,lowEx:low.slice(0,3),height:document.documentElement.scrollHeight,text:M.innerText.replace(/\\s+/g,' ').slice(0,260),emoji:(M.innerText.match(/\\p{Extended_Pictographic}/gu)||[]).length,usd:/\\$\\s?\\d|AED|OMR/.test(M.innerText)}`;
const rows = [];
for (const [i, r] of routes.entries()) { if (i % parts !== part - 1) continue;
  c.errs.length = c.net.length = c.dialogs.length = 0; await c.size(1440, 900); const t = Date.now(); await c.go(base + r);
  await c.until(`document.querySelector('main')&&!/^\\s*Loading/.test(document.querySelector('main').innerText)`); await sleep(1300); const f = r.slice(1).replace(/[0-9a-f-]{36}/, 'id').replace(/\//g, '_') || 'dashboard';
  const d = await c.run(PROBE); await c.shot(`${out}/${f}.jpg`); const api = c.net.filter((x) => x[1]?.includes('/rest/v1/') && !x[1].startsWith('OPTIONS'));
  await c.size(390, 844, true); await sleep(350); const m = await c.run(PROBE); await c.shot(`${out}/${f}.m.jpg`);
  rows.push({ route: r.replace(/[0-9a-f-]{36}/, '[id]'), ms: Date.now() - t, api: api.length, dup: api.length - new Set(api.map((x) => x[1])).size, bad: api.filter((x) => x[0] >= 400).map((x) => x[0] + ' ' + decodeURIComponent(x[1].split('/rest/v1/')[1])), errs: [...new Set(c.errs)], dialogs: [...c.dialogs], d, m });
  const L = rows.at(-1); console.log(L.route, '| api', L.api, 'dup', L.dup, 'bad', L.bad.length, '| err', L.errs.length, '| h1', d.h1, '| noLabel', `${d.noLabel}/${d.inputs}`, 'noName', d.noName, '| low', d.low, '| cut m', m.cut, 'd', d.cut, '| inline', d.inline);
}
fs.writeFileSync(`${out}/pages-${part}.json`, JSON.stringify(rows, null, 1)); await c.close(); process.exit(0);
