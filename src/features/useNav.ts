'use client';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/lib/context/AuthContext';
import { getRolePermissions, type RolePermission } from '@/lib/services/hierarchyService';
import { normRole } from '@/lib/utils/roles';
import { visibleNav } from '@/components/nav';
import { useFeatures } from './flags';

export function useNav() {
  const { user } = useAuth(); const role = user?.role || ''; const { on } = useFeatures(); const [perms, setPerms] = useState<RolePermission[]>([]);
  useEffect(() => { if (!role) return; let live = true; getRolePermissions().then((p) => { if (live) setPerms(p || []); }).catch(() => {}); return () => { live = false; }; }, [role]);
  return useMemo(() => visibleNav(role, on, (menu) => { const p = perms.find((x) => normRole(x.role_name) === normRole(role) && x.menu_key === menu); return !p || p.can_read; }), [role, on, perms]);
}
