'use client';
import { useEffect, useState } from 'react';
import { getRolePermissions, type RolePermission } from '@/lib/services/hierarchyService';
import { isAdminRole, normRole } from '@/lib/utils/roles';
import { useAuth } from '@/lib/context/AuthContext';

/** What the person's role may do in one part of the app. The database applies the same rules. */
export function usePerm(menu: string) {
  const { user } = useAuth(); const [rows, setRows] = useState<RolePermission[] | null>(null);
  useEffect(() => { let live = true; getRolePermissions().then((r) => { if (live) setRows(r || []); }).catch(() => { if (live) setRows([]); }); return () => { live = false; }; }, []);
  const p = rows?.find((x) => normRole(x.role_name) === normRole(user?.role) && x.menu_key === menu); const all = isAdminRole(user?.role);
  return { ready: rows !== null, read: all || !!p?.can_read, create: all || !!p?.can_create, edit: all || !!p?.can_edit, remove: all || !!p?.can_delete };
}
