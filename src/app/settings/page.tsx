'use client';

import { useEffect, useState } from 'react';
import { PageHeader } from '@/components/ui/PageHeader';
import { getCompanySettings, saveCompanySettings } from '@/lib/services/settingsService';
import { friendlyError } from '@/lib/utils/errors';
import { printHtml, printPage } from '@/lib/utils/print';
import { notify } from '@/lib/ui/dialogs';
import { Field, Note, useMe } from '@/features/ui';
import s from '@/features/features.module.css';

const KEYS = ['company_name', 'registration_number', 'gstin', 'sac_code', 'phone', 'email', 'address', 'bank_details', 'support_email', 'support_phone', 'approval_admin_override'] as const;
type Form = Record<(typeof KEYS)[number], string>;
const empty = Object.fromEntries(KEYS.map((k) => [k, ''])) as Form;

export default function CompanyProfilePage() {
  const me = useMe(); const [v, setV] = useState<Form>(empty); const [saved, setSaved] = useState<Form>(empty); const [state, setState] = useState<'loading' | 'ready' | 'saving'>('loading'); const [error, setError] = useState('');
  useEffect(() => { getCompanySettings().then((d) => { const f = Object.fromEntries(KEYS.map((k) => [k, d[k] || (k === 'sac_code' ? '9954' : k === 'approval_admin_override' ? 'on' : '')])) as Form; setV(f); setSaved(f); }).catch((e) => setError(friendlyError(e))).finally(() => setState('ready')); }, []);
  const put = (k: keyof Form) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value }); const dirty = KEYS.some((k) => v[k] !== saved[k]);
  const save = async () => {
    const bad = !v.company_name.trim() ? 'Enter the company name' : v.gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/i.test(v.gstin.trim()) ? 'The GSTIN does not look right. It has 15 characters.' : v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim()) ? 'The email does not look right' : v.support_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.support_email.trim()) ? 'The support email does not look right' : v.support_phone && !/^[+\d][\d\s()-]{6,18}$/.test(v.support_phone.trim()) ? 'The support phone number does not look right' : ''; if (bad) { setError(bad); return; }
    setState('saving'); setError(''); const body = Object.fromEntries(KEYS.map((k) => [k, k === 'gstin' ? v[k].trim().toUpperCase() : v[k].trim()])) as Form; try { await saveCompanySettings(body); setV(body); setSaved(body); window.dispatchEvent(new Event('buildora:settings')); notify('Company profile saved'); } catch (e) { setError(friendlyError(e)); } finally { setState('ready'); }
  };
  if (!me.admin) return <div className={s.page}><PageHeader group="Administration" title="Company profile" /><Note>Only administrators can change the company profile.</Note></div>;
  return (
    <div className={s.page}>
      <PageHeader group="Administration" title="Company profile" help="Printed on your bills, orders and payslips." actions={<><button type="button" className={s.btn} onClick={() => printPage(printHtml(v, { kind: 'Sample page', number: 'SAMPLE-001', to: { label: 'Bill to', name: 'Client name', lines: ['Client address'] }, facts: [['Date', new Date().toLocaleDateString('en-IN')]], columns: [{ label: 'Description' }, { label: 'Amount (₹)', right: true }], rows: [['Sample line', '1,000.00']], totals: [['Total', '1,000.00']], words: 1000, notes: v.bank_details ? [`Bank: ${v.bank_details}`] : [] }))}>Print a sample</button><button type="button" className={`${s.btn} ${s.main}`} disabled={!dirty || state !== 'ready'} onClick={() => void save()}>{state === 'saving' ? 'Saving…' : 'Save changes'}</button></>} />
      {error && <Note tone="bad">{error}</Note>}
      {state === 'loading' ? <p className={s.muted} role="status">Loading…</p> : <>
        {!saved.gstin && <Note tone="warn">Add your GSTIN before you print a tax invoice.</Note>}
        <section className={s.panel}><h2 className={s.h3}>Company</h2><div className={s.form}>
          <Field label="Company name" wide><input value={v.company_name} onChange={put('company_name')} /></Field>
          <Field label="Registration number (CIN)"><input value={v.registration_number} onChange={put('registration_number')} /></Field>
          <Field label="Phone"><input type="tel" value={v.phone} onChange={put('phone')} /></Field>
          <Field label="Email"><input type="email" value={v.email} onChange={put('email')} /></Field>
          <Field label="Address" wide><textarea value={v.address} onChange={put('address')} /></Field></div></section>
        <section className={s.panel}><h2 className={s.h3}>Tax and bank</h2><div className={s.form}>
          <Field label="GSTIN"><input value={v.gstin} onChange={put('gstin')} maxLength={15} style={{ textTransform: 'uppercase' }} /></Field>
          <Field label="SAC code for your work" hint="9954 is construction services"><input value={v.sac_code} onChange={put('sac_code')} /></Field>
          <Field label="Bank details for client payments" hint="Account name, number, IFSC and branch. Printed on client bills." wide><textarea value={v.bank_details} onChange={put('bank_details')} /></Field></div></section>
        <section className={s.panel}><h2 className={s.h3}>Customer support</h2><div className={s.form}>
          <Field label="Support email" hint="Shown to everyone at the bottom of the menu"><input type="email" value={v.support_email} onChange={put('support_email')} /></Field>
          <Field label="Support phone"><input type="tel" value={v.support_phone} onChange={put('support_phone')} /></Field></div></section>
        <section className={s.panel}><h2 className={s.h3}>Approvals</h2><Field label="When an administrator approves a document" hint="Nobody can ever approve a document they made themselves."><select value={v.approval_admin_override} onChange={put('approval_admin_override')}><option value="on">Their approval is enough</option><option value="off">The other approvers must still sign</option></select></Field></section>
      </>}
    </div>
  );
}
