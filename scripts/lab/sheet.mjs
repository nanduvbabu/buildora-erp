// node --experimental-websocket scripts/lab/sheet.mjs dir out.jpg cols width name1 name2 ...
import path from 'node:path'; import fs from 'node:fs'; import { open, sleep } from './chrome.mjs';
const [dir, out, cols, w, ...names] = process.argv.slice(2); const c = await open({ w: cols * w + 20, h: 900 });
const img = names.map((n) => `<figure style="margin:0"><figcaption>${n}</figcaption><img style="width:100%" src="data:image/jpeg;base64,${fs.readFileSync(path.join(dir, n + '.jpg')).toString('base64')}"></figure>`).join('');
const f = path.resolve(out + '.html'); fs.writeFileSync(f, `<body style="margin:8px;font:12px sans-serif;display:grid;gap:8px;grid-template-columns:repeat(${cols},1fr);align-items:start">${img}`);
await c.go('file:///' + f.replace(/\\/g, '/')); await sleep(400); const h = await c.run('return document.body.scrollHeight+16'); await c.size(cols * w + 20, h); await c.shot(out); await c.close(); fs.unlinkSync(f); process.exit(0);
