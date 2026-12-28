/** Calendar dates as YYYY-MM-DD in the person's own time zone. toISOString() gives yesterday before 05:30 in India. */
export const toDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const todayLocal = () => toDay(new Date());
export const daysFromToday = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return toDay(d); };
export const lastDayOfMonth = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`;
export const showDay = (v?: string | null) => (v ? new Date(v.length === 10 ? `${v}T00:00:00` : v).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '–');
