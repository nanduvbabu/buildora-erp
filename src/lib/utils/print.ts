import type { CompanySettings } from '@/lib/services/settingsService';

/** Makes typed text safe inside a printed page. */
export const escapeHtml = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const rs = (v: unknown) => Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const small = (n: number): string => (n < 20 ? ONES[n] : n < 100 ? `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}` : `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${small(n % 100)}` : ''}`);
/** 1,25,000.50 becomes "Rupees one lakh twenty five thousand and fifty paise only". */
export function amountInWords(v: number): string {
  let n = Math.round(Math.abs(v) * 100); const paise = n % 100; n = Math.floor(n / 100); const out: string[] = [];
  const crore = Math.floor(n / 1e7); if (crore) out.push(`${crore > 999 ? crore.toLocaleString('en-IN') : small(crore)} crore`); n %= 1e7;
  for (const [size, word] of [[1e5, 'lakh'], [1e3, 'thousand']] as const) { const q = Math.floor(n / size); if (q) out.push(`${small(q)} ${word}`); n %= size; }
  if (n) out.push(small(n));
  return `Rupees ${out.join(' ') || 'zero'}${paise ? ` and ${small(paise)} paise` : ''} only`;
}

export interface PrintDoc { kind: string; number: string; facts: [string, unknown][]; to: { label: string; name: string; lines?: (string | undefined | null)[] }; columns: { label: string; right?: boolean }[]; rows: unknown[][]; totals: [string, string][]; words?: number; notes?: string[]; signs?: string[] }
/** A letterhead page for orders and invoices. Every typed value is escaped. */
export function printHtml(c: CompanySettings, d: PrintDoc): string {
  const e = escapeHtml; const line = (...x: unknown[]) => x.filter(Boolean).map(e).join('<br>');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${e(d.kind)} ${e(d.number)}</title><style>
*{box-sizing:border-box}body{font:13px/1.5 "Segoe UI",Arial,sans-serif;color:#131c2b;margin:0;padding:32px;max-width:860px;margin:auto}h1{font-size:19px;margin:0 0 2px}header,.two,footer{display:flex;justify-content:space-between;gap:28px}header{border-bottom:3px solid #f5a524;padding-bottom:16px}header>div:last-child{text-align:right}.k{font-size:17px;font-weight:700}.two{padding:18px 0}.two>div{flex:1}small,.m{color:#475367;font-size:12px}dl{display:grid;grid-template-columns:auto 1fr;gap:2px 14px;margin:0}dt{color:#475367}dd{margin:0;font-weight:600}
table{width:100%;border-collapse:collapse}th{text-align:left;background:#eef2f7;padding:8px 10px;font-size:12px}td{padding:8px 10px;border-bottom:1px solid #dde3eb;vertical-align:top}.r{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.t{width:330px;margin:14px 0 0 auto}.t tr:last-child td{font-weight:700;font-size:15px;border-top:2px solid #131c2b;border-bottom:0}.w{margin:16px 0;padding:10px 12px;background:#f8fafc}footer{margin-top:64px}footer div{min-width:180px;border-top:1px solid #131c2b;padding-top:6px;text-align:center}tr{break-inside:avoid}@page{margin:12mm}@media print{body{padding:0}}
</style></head><body><header><div><h1>${e(c.company_name || 'Your company')}</h1><div class="m">${line(c.address, c.phone && `Phone ${c.phone}`, c.email)}${c.gstin ? `<br><b>GSTIN ${e(c.gstin)}</b>` : ''}</div></div><div><div class="k">${e(d.kind)}</div><div>${e(d.number)}</div></div></header>
<div class="two"><div><small>${e(d.to.label)}</small><br><b>${e(d.to.name)}</b><div class="m">${line(...(d.to.lines || []))}</div></div><dl>${d.facts.filter(([, v]) => v).map(([k, v]) => `<dt>${e(k)}</dt><dd>${e(v)}</dd>`).join('')}</dl></div>
<table><thead><tr>${d.columns.map((x) => `<th${x.right ? ' class="r"' : ''}>${e(x.label)}</th>`).join('')}</tr></thead><tbody>${d.rows.map((r) => `<tr>${r.map((v, i) => `<td${d.columns[i]?.right ? ' class="r"' : ''}>${e(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>
<table class="t"><tbody>${d.totals.map(([k, v]) => `<tr><td>${e(k)}</td><td class="r">${e(v)}</td></tr>`).join('')}</tbody></table>
${d.words === undefined ? '' : `<p class="w">${e(amountInWords(d.words))}</p>`}${(d.notes || []).map((x) => `<p class="m">${e(x)}</p>`).join('')}
<footer>${(d.signs || ['Prepared by', 'Authorised signatory']).map((x) => `<div>${e(x)}</div>`).join('')}</footer></body></html>`;
}
/** Prints from a hidden frame, so no pop-up has to be allowed. */
export function printPage(html: string) {
  const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'; f.title = 'Print'; f.setAttribute('aria-hidden', 'true'); f.setAttribute('sandbox', 'allow-same-origin allow-modals'); f.srcdoc = html;
  f.onload = () => { const w = f.contentWindow!; w.onafterprint = () => setTimeout(() => f.remove(), 500); w.focus(); w.print(); setTimeout(() => f.remove(), 120000); };
  document.body.appendChild(f);
}
export function saveFile(name: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime })); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
