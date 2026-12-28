// Every feature beyond the basic pages. Core ones are always on; the rest are switched on in Feature Hub (/admin/features).
export type FeatureGroup = 'Cost & contracts' | 'Site & quality' | 'Stores & plant' | 'Control & insight';
export type PermKey = 'Overview' | 'Operations' | 'Resources' | 'Core HR' | 'Finance';

export interface Feature {
  id: string;
  name: string;
  group: FeatureGroup;
  icon: string;
  /** What the person can do with it. */
  summary: string;
  /** The gap in today's app that it fills. */
  why: string;
  /** Where established systems have the same thing. */
  seenIn?: string;
  permKey: PermKey;
  /** Only administrators may open it. */
  adminOnly?: boolean;
  /** Table that must exist; missing means the setup file has not been run yet. */
  needsTable?: string;
  /** Works without a page of its own. */
  noPage?: boolean;
  needs?: string[];
  /** Part of the everyday app: always on. */
  core?: boolean;
}

export const FEATURES: Feature[] = [
  { id: 'cost-codes', core: true, name: 'Cost code library', group: 'Cost & contracts', icon: 'ListTree', permKey: 'Operations', summary: 'Add, rename and retire cost codes, or load a ready starter list of 32.', why: 'One list of codes ties the BOQ, orders, bills and reports together.', seenIn: 'Procore, SAP, Oracle Unifier' },
  { id: 'procure', core: true, name: 'Procure to pay', group: 'Cost & contracts', icon: 'ShoppingCart', permKey: 'Resources', needs: ['cost-codes'], summary: 'Request, order, goods received and vendor bill, with approval at each step and a three-way check.', why: 'Every rupee is requested, approved, received and matched before it is paid.', seenIn: 'SAP, Oracle, ERPNext' },
  { id: 'quotes', name: 'Vendor quote comparison', group: 'Cost & contracts', icon: 'Scale', permKey: 'Resources', needsTable: 'vendor_quotes', summary: 'Record quotes for one item and see the cheapest landed rate, delivery time and saving.', why: 'The reason a vendor was chosen stays on record.', seenIn: 'Procore Bidding, Ramco' },
  { id: 'contracts', core: true, name: 'Subcontracts, measurement and variations', group: 'Cost & contracts', icon: 'FileSignature', permKey: 'Operations', needs: ['cost-codes'], summary: 'Create subcontracts, measure work, certify payment with retention, GST and TDS, and approve variations.', why: 'Subcontractors are paid for measured work, within the contract value.', seenIn: 'Procore Commitments, Oracle Unifier' },
  { id: 'cash-flow', name: '13-week cash forecast', group: 'Cost & contracts', icon: 'Waves', permKey: 'Finance', summary: 'See expected money in and out week by week, and the first week cash runs short.', why: 'See next month’s shortfall while there is still time to act.', seenIn: 'Oracle Unifier Cash Flow' },
  { id: 'earned-value', name: 'Earned value and final cost', group: 'Cost & contracts', icon: 'TrendingUp', permKey: 'Operations', summary: 'Compare planned, earned and actual cost, and forecast the final cost of each project.', why: 'Overruns show while the work can still be changed.', seenIn: 'Oracle Primavera, Unifier' },

  { id: 'site-diary', name: 'Site diary with measured progress', group: 'Site & quality', icon: 'NotebookPen', permKey: 'Operations', summary: 'Daily diary with quantities done against BOQ items, approval, and a message ready for WhatsApp.', why: 'Progress adds up by quantity instead of sitting in free text.', seenIn: 'Procore Daily Log' },
  { id: 'snags', name: 'Snag list', group: 'Site & quality', icon: 'ListChecks', permKey: 'Operations', summary: 'Log defects by location, mark resolved, then verified by a second look.', why: 'Handover defects have one list and a second check.', seenIn: 'Procore Punch List' },
  { id: 'quality', core: true, name: 'Inspections and NCR entry', group: 'Site & quality', icon: 'BadgeCheck', permKey: 'Operations', summary: 'Record inspections with pass or fail, raise and close NCRs.', why: 'Failed work is recorded, followed up and closed.', seenIn: 'Autodesk Forma, Procore Quality' },
  { id: 'schedule', core: true, name: 'Milestones and schedule board', group: 'Site & quality', icon: 'GanttChart', permKey: 'Operations', summary: 'Edit milestones, link tasks, save a baseline and see slips and clashes on a timeline.', why: 'Slips show against the first plan.', seenIn: 'Primavera P6, Procore Schedule' },
  { id: 'safety-plus', name: 'Safety observations, talks and permits', group: 'Site & quality', icon: 'HardHat', permKey: 'Operations', summary: 'Record hazards before they become incidents, toolbox talks, and permits to work with expiry.', why: 'Catch hazards before someone is hurt.', seenIn: 'Procore Safety' },
  { id: 'rfis', name: 'RFIs', group: 'Site & quality', icon: 'MessageCircleQuestion', permKey: 'Operations', needsTable: 'rfis', summary: 'Ask the consultant a question, track who must answer and by when, and note cost or time effect.', why: 'Site questions get an owner and a date.', seenIn: 'Procore, Aconex' },
  { id: 'submittals', name: 'Submittals', group: 'Site & quality', icon: 'Stamp', permKey: 'Operations', needsTable: 'submittals', summary: 'Send material samples and shop drawings for approval, with revisions and due dates.', why: 'Know what was approved for use.', seenIn: 'Procore, Aconex' },
  { id: 'drawings', name: 'Drawing register', group: 'Site & quality', icon: 'Ruler', permKey: 'Operations', needsTable: 'drawings', summary: 'Keep the current revision of every drawing and mark older ones superseded.', why: 'Nobody builds from an old drawing.', seenIn: 'Procore Drawings, Aconex' },

  { id: 'stores', name: 'Site stores and stock', group: 'Stores & plant', icon: 'Warehouse', permKey: 'Resources', summary: 'Stores per project, live balance, material issues to a cost code, and transfers between stores.', why: 'Stock has a history: who took what, where and why.', seenIn: 'ERPNext, SAP' },
  { id: 'plant', name: 'Equipment hours and upkeep', group: 'Stores & plant', icon: 'Truck', permKey: 'Resources', summary: 'Log hours and cost per machine, keep maintenance history, and see cost per hour.', why: 'Know what each machine costs per hour.', seenIn: 'Oracle, Ramco' },
  { id: 'labour', name: 'Labour cost by work', group: 'Stores & plant', icon: 'Users', permKey: 'Core HR', needs: ['cost-codes'], summary: 'Allocate hours to projects and cost codes, priced from salary, and see cost per trade.', why: 'Labour is often the largest site cost, so it belongs on the project.', seenIn: 'Procore Timesheets' },

  { id: 'tower', core: true, name: 'Control tower', group: 'Control & insight', icon: 'LayoutGrid', permKey: 'Overview', summary: 'All projects on one page with cost, time, quality and safety signals, worst first.', why: 'Find the project in trouble without opening each one.', seenIn: 'Procore, Forma Insight' },
  { id: 'alerts', core: true, name: 'Alerts inbox', group: 'Control & insight', icon: 'BellRing', permKey: 'Overview', summary: 'Everything overdue or waiting for you: approvals, invoices, permits, stock, maintenance.', why: 'Nothing waits because somebody forgot.', seenIn: 'All leading systems' },
  { id: 'search', core: true, name: 'Working search', group: 'Control & insight', icon: 'Search', permKey: 'Overview', noPage: true, summary: 'Makes the search box at the top work: projects, people, vendors, orders, invoices and pages.', why: 'Reach any record in a few keys.' },
  { id: 'compliance', name: 'Statutory calendar', group: 'Control & insight', icon: 'CalendarClock', permKey: 'Finance', summary: 'GST, TDS, PF and ESI due dates with a done mark, for monthly filers.', why: 'Late filing costs interest and fees.', seenIn: 'Tally, ERPNext India' },
  { id: 'team', core: true, name: 'Project team access', group: 'Control & insight', icon: 'UserPlus', permKey: 'Operations', needsTable: 'rfis', summary: 'Choose who can see and work on each project.', why: 'People see only the projects they work on.', seenIn: 'Procore Directory' },
  { id: 'audit-trail', core: true, name: 'Audit trail', group: 'Control & insight', icon: 'History', permKey: 'Overview', adminOnly: true, needsTable: 'rfis', summary: 'Who changed what and when, with before and after values.', why: 'Every change has a name and a time.', seenIn: 'SAP, Oracle' },
];

export const GROUPS: FeatureGroup[] = ['Cost & contracts', 'Site & quality', 'Stores & plant', 'Control & insight'];
export const featureById = (id: string) => FEATURES.find((f) => f.id === id);
export const CORE = FEATURES.filter((f) => f.core).map((f) => f.id);
export { isAdminRole as isAdmin } from '@/lib/utils/roles';
