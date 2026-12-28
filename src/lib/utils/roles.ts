/** Role names as stored in the database, and how people read them. */
export const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: 'Super Admin', ADMIN: 'Admin', MD: 'Managing Director', DIRECTOR: 'Director', PROJECT_MANAGER: 'Project Manager', QS: 'Quantity Surveyor',
  PURCHASE_HEAD: 'Purchase Head', ACCOUNTS_HEAD: 'Accounts Head', HR_MANAGER: 'HR Manager', ENGINEER: 'Site Engineer', VIEWER: 'Viewer',
};
export const normRole = (r?: string | null) => { const x = (r || '').trim().toUpperCase().replace(/[\s-]+/g, '_'); return x === 'PM' ? 'PROJECT_MANAGER' : x === 'SITE_ENGINEER' ? 'ENGINEER' : x; };
export const roleLabel = (r?: string | null) => ROLE_LABELS[normRole(r)] || (r || 'Staff').replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
export const isAdminRole = (r?: string | null) => ['SUPER_ADMIN', 'ADMIN'].includes(normRole(r));
export const roleIn = (r: string | null | undefined, ...list: string[]) => isAdminRole(r) || list.includes(normRole(r));
/** Same groups as the database rules in 20261229000001. */
export const seesMoney = (r?: string | null) => roleIn(r, 'PROJECT_MANAGER', 'DIRECTOR', 'MD', 'ACCOUNTS_HEAD', 'PURCHASE_HEAD', 'QS');
export const seesPay = (r?: string | null) => roleIn(r, 'HR_MANAGER', 'ACCOUNTS_HEAD', 'DIRECTOR', 'MD');
export const canWrite = (r?: string | null) => !!r && normRole(r) !== 'VIEWER';
