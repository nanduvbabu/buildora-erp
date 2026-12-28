'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { createSystemRole, getRolePermissions, invalidateRolePermissionsCache, updateRolePermission, type RolePermission } from '@/lib/services/hierarchyService';
import { friendlyError } from '@/lib/utils/errors';
import { normRole, ROLE_LABELS, roleLabel } from '@/lib/utils/roles';
import { askText, notify, showError } from '@/lib/ui/dialogs';
import { useRows } from '@/features/data';
import { DataTable, Note, useMe } from '@/features/ui';
import s from '@/features/features.module.css';

const PARTS: [string, string][] = [['Overview', 'Dashboard'], ['Operations', 'Projects, tasks, billing and site'], ['Resources', 'Materials, equipment and purchasing'], ['Finance', 'Expenses and accounts'], ['Core HR', 'People, attendance and leave'], ['Settings', 'Administration']];
const ACTS = [['can_read', 'See'], ['can_create', 'Add'], ['can_edit', 'Change'], ['can_delete', 'Delete'], ['can_approve', 'Approve']] as const;

export default function RolesPage() {
  const me = useMe(); const boss = normRole(me.role) === 'SUPER_ADMIN'; const users = useRows({ table: 'app_users', select: 'id, role' }); const [perms, setPerms] = useState<RolePermission[] | null>(null); const [error, setError] = useState(''); const [picked, setPicked] = useState('PROJECT_MANAGER'); const [saving, setSaving] = useState('');
  const load = useCallback(async () => { try { invalidateRolePermissionsCache(); setPerms(await getRolePermissions()); } catch (e) { setPerms([]); setError(friendlyError(e)); } }, []); useEffect(() => { queueMicrotask(() => void load()); }, [load]);
  if (!me.admin) return <div className={s.page}><PageHeader group="Administration" title="Roles & permissions" /><Note>Only administrators can see this page.</Note></div>;
  const all = perms || []; const order = Object.keys(ROLE_LABELS); const roles = [...new Set([...order, ...all.map((p) => normRole(p.role_name))])]; const people = (r: string) => users.rows.filter((u) => normRole(u.role) === r).length; const full = ['SUPER_ADMIN', 'ADMIN'].includes(picked);
  const raw = all.find((p) => normRole(p.role_name) === picked)?.role_name || picked; const row = (part: string) => all.find((p) => normRole(p.role_name) === picked && p.menu_key === part); const parts = [...PARTS, ...[...new Set(all.map((p) => p.menu_key))].filter((k) => !PARTS.some(([x]) => x === k)).map((k) => [k, k] as [string, string])];
  const flip = async (part: string, act: (typeof ACTS)[number][0]) => {
    const old = row(part); const next: RolePermission = { role_name: old?.role_name || raw, menu_key: part, can_read: !!old?.can_read, can_create: !!old?.can_create, can_edit: !!old?.can_edit, can_delete: !!old?.can_delete, can_approve: !!old?.can_approve }; next[act] = !next[act]; if (act === 'can_read' && !next.can_read) for (const [a] of ACTS) next[a] = false; else if (next[act]) next.can_read = true;
    setSaving(part + act); try { await updateRolePermission(next.role_name, part, next); setPerms([...all.filter((p) => p !== old), next]); notify(`${roleLabel(picked)} updated`); } catch (e) { showError(e, 'The permission was not changed'); } finally { setSaving(''); }
  };
  const add = async () => { const name = await askText('New role', { label: 'Role name', hint: 'It starts with no permissions. Tick what it may do.', action: 'Add role' }); if (!name) return; const key = normRole(name).replace(/[^A-Z0-9_]/g, ''); if (!key || roles.includes(key)) { notify(key ? 'This role already exists' : 'Use letters in the name', 'bad'); return; } try { await createSystemRole(key, PARTS.map(([k]) => k)); await load(); setPicked(key); notify('Role added'); } catch (e) { showError(e, 'The role was not added'); } };
  return (
    <div className={s.page}>
      <PageHeader group="Administration" title="Roles & permissions" help="What each role may see and do." actions={boss && <button type="button" className={s.btn} onClick={() => void add()}><Plus size={16} aria-hidden /> New role</button>} />
      {error && <Note tone="bad">{error}</Note>}{!boss && <Note>Only a Super Admin can change permissions.</Note>}
      <div className={s.group}><select className={`${s.input} ${s.auto}`} aria-label="Role" value={picked} onChange={(e) => setPicked(e.target.value)}>{roles.map((r) => <option key={r} value={r}>{roleLabel(r)}{users.loading || users.error ? '' : ` (${people(r)})`}</option>)}</select><span className={s.muted}>{full ? 'Administrators may do everything.' : 'Changes apply when the person opens the next page.'}</span></div>
      {!perms ? <p className={s.muted} role="status">Loading…</p> : <DataTable plain label={`Permissions of ${roleLabel(picked)}`} rows={parts.map(([k, l]) => ({ id: k, l }))} empty="" cols={[{ label: 'Part of the app', cell: (r) => r.l }, ...ACTS.map(([a, l]) => ({ label: l, cell: (r: { id?: string; l?: string }) => <input type="checkbox" aria-label={`${l}: ${r.l}`} checked={full || !!row(r.id!)?.[a]} disabled={full || !boss || !!saving} onChange={() => void flip(r.id!, a)} /> }))]} />}
      <p className={s.muted}>Some rules are fixed: engineers and viewers never see prices, salaries are for HR, accounts and directors, and project data is for that project’s members.</p>
    </div>
  );
}
