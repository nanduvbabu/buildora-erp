import { Banknote, BellRing, BadgeCheck, Building2, CalendarClock, CalendarDays, CheckSquare, ClipboardList, Clock, FileSignature, FolderOpen, GanttChart, Handshake, HardHat, History, Blocks, KeyRound, LayoutDashboard, LayoutGrid, ListChecks, ListTree, MessageCircleQuestion, NotebookPen, Plane, ReceiptIndianRupee, Ruler, Scale, Settings, ShieldCheck, ShoppingCart, SlidersHorizontal, Stamp, Store, TrendingUp, Truck, UserPlus, Users, Wallet, Warehouse, Waves, Workflow, Boxes, Gauge, type LucideIcon } from 'lucide-react';
import { roleIn, seesMoney, seesPay } from '@/lib/utils/roles';

export interface NavItem { name: string; href: string; icon: LucideIcon; perm: string; /** Optional feature that must be on. */ feature?: string; show?: (role: string) => boolean; words?: string }
export interface NavGroup { title: string; items: NavItem[] }
const admin = (r: string) => roleIn(r); const m = (id: string) => `/modules/${id}`;

/** One list for the sidebar and the search box. */
export const NAV: NavGroup[] = [
  { title: 'Overview', items: [
    { name: 'Dashboard', href: '/', icon: LayoutDashboard, perm: 'Overview' },
    { name: 'Control tower', href: m('tower'), icon: LayoutGrid, perm: 'Overview', feature: 'tower' },
    { name: 'Alerts', href: m('alerts'), icon: BellRing, perm: 'Overview', feature: 'alerts' },
  ] },
  { title: 'Projects', items: [
    { name: 'All projects', href: '/projects', icon: Building2, perm: 'Overview' },
    { name: 'BOQ', href: '/boq', icon: Ruler, perm: 'Operations', words: 'bill of quantities estimate' },
    { name: 'Schedule', href: m('schedule'), icon: GanttChart, perm: 'Operations', feature: 'schedule', words: 'planning milestones gantt' },
    { name: 'Tasks', href: '/tasks', icon: CheckSquare, perm: 'Operations' },
    { name: 'Task board', href: '/tasks/board', icon: ClipboardList, perm: 'Operations', words: 'kanban' },
    { name: 'Project team', href: m('team'), icon: UserPlus, perm: 'Operations', feature: 'team', show: (r) => roleIn(r, 'PROJECT_MANAGER') },
  ] },
  { title: 'Commercial', items: [
    { name: 'Cost vs budget', href: '/cost-control', icon: TrendingUp, perm: 'Operations', show: seesMoney },
    { name: 'Client billing', href: '/billing', icon: ReceiptIndianRupee, perm: 'Operations', show: seesMoney, words: 'invoice ra bill receipt' },
    { name: 'Subcontracts', href: m('contracts'), icon: FileSignature, perm: 'Operations', feature: 'contracts', words: 'measurement variation ipc certificate' },
    { name: 'Cash forecast', href: m('cash-flow'), icon: Waves, perm: 'Finance', feature: 'cash-flow', show: seesMoney },
    { name: 'Earned value', href: m('earned-value'), icon: Gauge, perm: 'Operations', feature: 'earned-value', show: seesMoney },
    { name: 'Cost codes', href: m('cost-codes'), icon: ListTree, perm: 'Operations', feature: 'cost-codes' },
    { name: 'Clients', href: '/clients', icon: Handshake, perm: 'Resources' },
  ] },
  { title: 'Purchasing & stores', items: [
    { name: 'Purchase orders', href: '/procurement', icon: ShoppingCart, perm: 'Resources', words: 'po procurement' },
    { name: 'Procure to pay', href: m('procure'), icon: Workflow, perm: 'Resources', feature: 'procure', words: 'request goods receipt vendor bill grn' },
    { name: 'Vendor quotes', href: m('quotes'), icon: Scale, perm: 'Resources', feature: 'quotes' },
    { name: 'Materials', href: '/materials', icon: Boxes, perm: 'Resources', words: 'stock' },
    { name: 'Site stores', href: m('stores'), icon: Warehouse, perm: 'Resources', feature: 'stores' },
    { name: 'Equipment', href: '/equipment', icon: Truck, perm: 'Resources', words: 'plant machinery' },
    { name: 'Equipment hours', href: m('plant'), icon: Clock, perm: 'Resources', feature: 'plant' },
    { name: 'Vendors', href: '/vendors', icon: Store, perm: 'Resources' },
    { name: 'Contractors', href: '/contractors', icon: HardHat, perm: 'Resources' },
  ] },
  { title: 'Site & quality', items: [
    { name: 'Daily reports', href: '/reports/site', icon: ClipboardList, perm: 'Operations' },
    { name: 'Site diary', href: m('site-diary'), icon: NotebookPen, perm: 'Operations', feature: 'site-diary' },
    { name: 'Inspections & NCR', href: m('quality'), icon: BadgeCheck, perm: 'Operations', feature: 'quality' },
    { name: 'Snag list', href: m('snags'), icon: ListChecks, perm: 'Operations', feature: 'snags', words: 'defects punch list' },
    { name: 'Safety incidents', href: '/safety', icon: ShieldCheck, perm: 'Operations' },
    { name: 'Safety observations', href: m('safety-plus'), icon: HardHat, perm: 'Operations', feature: 'safety-plus', words: 'toolbox talk permit' },
    { name: 'RFIs', href: m('rfis'), icon: MessageCircleQuestion, perm: 'Operations', feature: 'rfis' },
    { name: 'Submittals', href: m('submittals'), icon: Stamp, perm: 'Operations', feature: 'submittals' },
    { name: 'Drawings', href: m('drawings'), icon: Ruler, perm: 'Operations', feature: 'drawings' },
  ] },
  { title: 'People', items: [
    { name: 'Employees', href: '/employees', icon: Users, perm: 'Core HR' },
    { name: 'Attendance', href: '/attendance', icon: Clock, perm: 'Core HR' },
    { name: 'Timesheets', href: '/attendance/timesheets', icon: CalendarDays, perm: 'Core HR' },
    { name: 'Corrections', href: '/attendance/corrections', icon: History, perm: 'Core HR', show: (r) => roleIn(r, 'HR_MANAGER', 'PROJECT_MANAGER') },
    { name: 'Attendance reports', href: '/attendance/reports', icon: TrendingUp, perm: 'Core HR', show: (r) => roleIn(r, 'HR_MANAGER', 'PROJECT_MANAGER', 'ACCOUNTS_HEAD', 'DIRECTOR', 'MD') },
    { name: 'Leave', href: '/leave', icon: Plane, perm: 'Core HR' },
    { name: 'Leave balances', href: '/leave/balances', icon: Scale, perm: 'Core HR' },
    { name: 'Shifts', href: '/shifts', icon: CalendarClock, perm: 'Core HR' },
    { name: 'Shift calendar', href: '/shifts/schedules', icon: CalendarDays, perm: 'Core HR' },
    { name: 'Labour cost', href: m('labour'), icon: HardHat, perm: 'Core HR', feature: 'labour', show: seesPay },
    { name: 'Employee records', href: '/documents', icon: FolderOpen, perm: 'Core HR', show: (r) => roleIn(r, 'HR_MANAGER') },
  ] },
  { title: 'Finance', items: [
    { name: 'Expenses', href: '/expenses', icon: Wallet, perm: 'Finance' },
    { name: 'Payroll', href: '/payroll', icon: Banknote, perm: 'Finance', show: seesPay },
    { name: 'Statutory calendar', href: m('compliance'), icon: CalendarClock, perm: 'Finance', feature: 'compliance', show: seesPay, words: 'gst tds pf esi' },
  ] },
  { title: 'Administration', items: [
    { name: 'Company profile', href: '/settings', icon: Settings, perm: 'Settings', show: admin },
    { name: 'Users', href: '/settings/users', icon: KeyRound, perm: 'Settings', show: admin },
    { name: 'Roles & permissions', href: '/settings/roles', icon: ShieldCheck, perm: 'Settings', show: admin },
    { name: 'Approval steps', href: '/settings/approvals', icon: Workflow, perm: 'Settings', show: admin },
    { name: 'Departments & titles', href: '/settings/hierarchy', icon: ListTree, perm: 'Settings', show: admin },
    { name: 'Preferences', href: '/settings/preferences', icon: SlidersHorizontal, perm: 'Settings', show: admin },
    { name: 'Company files', href: '/admin/documents', icon: FolderOpen, perm: 'Settings', show: admin },
    { name: 'Audit trail', href: m('audit-trail'), icon: History, perm: 'Settings', feature: 'audit-trail', show: admin },
    { name: 'Feature hub', href: '/admin/features', icon: Blocks, perm: 'Settings', show: admin },
  ] },
];

/** What this person can open. Until the permissions arrive only the role decides. */
export function visibleNav(role: string, on: ReadonlySet<string>, mayRead: (menu: string) => boolean): NavGroup[] {
  return NAV.map((g) => ({ ...g, items: g.items.filter((i) => (!i.feature || on.has(i.feature)) && (!i.show || i.show(role)) && (roleIn(role) || mayRead(i.perm))) })).filter((g) => g.items.length);
}
