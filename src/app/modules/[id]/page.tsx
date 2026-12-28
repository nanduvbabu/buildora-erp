'use client';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { PageHeader } from '@/components/ui/PageHeader';
import { getRolePermissions, type RolePermission } from '@/lib/services/hierarchyService';
import { useRows } from '@/features/data';
import { useFeatures } from '@/features/flags';
import { MODULES, TABS } from '@/features/modules';
import { ModulePage } from '@/features/ModulePage';
import { PAGES } from '@/features/pages';
import { featureById } from '@/features/registry';
import { Note, useMe } from '@/features/ui';
import s from '@/features/features.module.css';

const remembered = () => { try { return localStorage.getItem('bh.project') || ''; } catch { return ''; } };

function Feature() {
  const { id } = useParams<{ id: string }>(); const router = useRouter(); const params = useSearchParams(); const { ready, on } = useFeatures(); const me = useMe(); const [perms, setPerms] = useState<RolePermission[] | null>(null); const f = featureById(id); const active = ready && !!f && on.has(f.id);
  useEffect(() => { let live = true; getRolePermissions().then((p) => { if (live) setPerms(p); }).catch(() => { if (live) setPerms([]); }); return () => { live = false; }; }, []);
  const projects = useRows({ table: 'projects', select: 'id,name', order: 'name', asc: true, skip: !active });
  if (!f || f.noPage) return <Note tone="bad">This page does not exist. <Link className={s.link} href="/">Go to the dashboard</Link></Note>;
  if (!ready || !perms) return <p className={s.muted} role="status">Loading…</p>;
  if (!active) return <div className={s.page}><PageHeader title={f.name} help={f.summary} /><Note>This feature is switched off. {me.admin ? <Link className={s.link} href="/admin/features">Open Feature Hub</Link> : 'Ask an administrator to switch it on.'}</Note></div>;
  const p = perms.find((x) => x.role_name === me.role && x.menu_key === f.permKey);
  if ((p && !p.can_read) || (f.adminOnly && !me.admin)) return <div className={s.page}><PageHeader title={f.name} /><Note tone="bad">Your role does not include this page.</Note></div>;
  const tabs = TABS[f.id]; const tab = tabs.find(([k]) => k === params.get('tab'))?.[0] || tabs[0][0]; const def = MODULES[tab]; const special = PAGES[tab]; const byProject = def ? !def.company : special.project;
  const known = (x: string | null) => (x && projects.rows.some((r) => r.id === x) ? x : ''); const project = known(params.get('project')) || known(remembered()) || projects.rows[0]?.id || ''; const canWrite = me.write && (me.admin || !p || !!(p.can_create ?? true));
  const go = (next: Record<string, string>) => router.replace(`/modules/${f.id}?${new URLSearchParams({ tab, ...(project ? { project } : {}), ...next })}`, { scroll: false }); const View = special?.view;
  return (
    <div className={s.page}>
      <PageHeader group={f.group} title={f.name} help={f.summary} actions={byProject && projects.rows.length ? <select className={`${s.input} ${s.auto}`} aria-label="Project" value={project} onChange={(e) => { try { localStorage.setItem('bh.project', e.target.value); } catch { /* not kept */ } go({ project: e.target.value }); }}>{projects.rows.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select> : undefined} />
      {tabs.length > 1 && <div className={s.tabs} role="group" aria-label={`${f.name} sections`}>{tabs.map(([k, t]) => <button key={k} type="button" aria-pressed={k === tab} className={`${s.tab} ${k === tab ? s.tabOn : ''}`} onClick={() => go({ tab: k })}>{t}</button>)}</div>}
      {byProject && projects.error ? <Note tone="bad">{projects.error}</Note> : byProject && projects.loading ? <p className={s.muted} role="status">Loading…</p> : byProject && !project ? <Note>Create a project first. <Link className={s.link} href="/projects?new=1">New project</Link></Note> : def ? <ModulePage key={`${tab}${project}`} def={def} projectId={project} canWrite={canWrite} /> : View ? <View key={`${tab}${project}`} projectId={project} canWrite={canWrite} /> : null}
    </div>
  );
}
export default function Page() { return <Suspense fallback={<p>Loading…</p>}><Feature /></Suspense>; }
