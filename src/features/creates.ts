import { CalendarPlus, ClipboardList, FileText, FolderPlus, ListChecks, ReceiptIndianRupee, ShoppingCart, UserPlus, type LucideIcon } from 'lucide-react';
import { canWrite, roleIn, seesMoney } from '@/lib/utils/roles';

export interface Create { name: string; about: string; href: string; icon: LucideIcon }
/** Everything this person may add. Each one opens as a pop-up on its own page. */
export function createsFor(role: string): Create[] {
  const write = canWrite(role);
  return ([
    [write, 'Daily site report', 'Work done, problems and material used today', '/reports/site', ClipboardList],
    [write, 'Task', 'Give someone work with a due date', '/tasks', ListChecks],
    [write, 'Expense', 'Send a bill for approval', '/expenses', ReceiptIndianRupee],
    [true, 'Leave request', 'Ask for days off', '/leave', CalendarPlus],
    [write && roleIn(role, 'PROJECT_MANAGER', 'ENGINEER', 'PURCHASE_HEAD', 'ACCOUNTS_HEAD', 'QS', 'DIRECTOR', 'MD'), 'Purchase order', 'Order material from a vendor', '/procurement', ShoppingCart],
    [seesMoney(role) && write, 'Client bill', 'Raise a running account bill', '/billing', FileText],
    [roleIn(role, 'PROJECT_MANAGER', 'DIRECTOR', 'MD'), 'Project', 'Start a new project', '/projects', FolderPlus],
    [roleIn(role, 'HR_MANAGER'), 'Employee', 'Add someone to the company', '/employees', UserPlus],
  ] as [boolean, string, string, string, LucideIcon][]).filter((x) => x[0]).map(([, name, about, href, icon]) => ({ name, about, href: `${href}?new=1`, icon }));
}
