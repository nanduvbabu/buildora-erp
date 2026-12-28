import { SYSTEM_ROUTES, WORKFLOW_GUIDES, RouteInfo } from './knowledgeBase';
import {
  getPendingApprovals,
  getTasksSummary,
  summarizeParticularEntity,
  PendingApprovalsSummary,
  TaskSummaryItem,
  EntitySummary,
} from './liveDataServices';
import { composeSmartEmail, DraftEmail } from './emailComposer';
import { runGeminiAgent } from './geminiAgent';

export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  actionCard?: {
    type: 'navigation' | 'approvals' | 'tasks' | 'summary' | 'email';
    title: string;
    route?: string;
    routeLabel?: string;
    approvalsData?: PendingApprovalsSummary;
    tasksData?: TaskSummaryItem[];
    summaryData?: EntitySummary;
    emailData?: DraftEmail;
  };
  suggestedPrompts?: string[];
}

export interface ProcessQueryContext {
  query: string;
  history?: ChatMessage[];
  currentRoute?: string;
  userRole?: string;
  userName?: string;
  userEmail?: string;
  useGemini?: boolean;
  authHeader?: string;
}

const MONEY_ROLES = ['SUPER_ADMIN', 'ADMIN', 'MD', 'DIRECTOR', 'PROJECT_MANAGER', 'QS', 'ACCOUNTS_HEAD', 'PURCHASE_HEAD'];
const START = ['What waits for approval?', 'Show my tasks', 'How to ask for leave', 'Draft an email'];
const say = (text: string, actionCard?: ChatMessage['actionCard'], suggestedPrompts: string[] = START): ChatMessage => ({ id: generateId(), sender: 'assistant', text, timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }), actionCard, suggestedPrompts });

/** Answers from the records and the page list. The Gemini agent takes over when it is set up and nothing here fits. */
export async function processAIQuery(ctx: ProcessQueryContext): Promise<ChatMessage> {
  try { return await answer(ctx); } catch (e) { console.error('Assistant', e); return say('I could not read the records just now. Please try again in a minute.'); }
}

async function answer(ctx: ProcessQueryContext): Promise<ChatMessage> {
  const query = ctx.query.trim().toLowerCase(); const role = ctx.userRole || 'VIEWER'; const has = (...w: string[]) => w.some((x) => query.includes(x));
  if (ctx.useGemini && process.env.GEMINI_API_KEY) { const r = await runGeminiAgent(ctx); if (r) return r; }

  if (has('draft', 'compose', 'email', 'write a letter')) { const d = composeSmartEmail({ intent: query, senderName: ctx.userName }); return say(`Here is a draft: **${d.title}**. Fill in the parts in [brackets] before you send it.`, { type: 'email', title: d.title, emailData: d }, ['Draft a payment reminder', 'Draft a letter to a vendor', 'Draft a project update']); }

  const guide = WORKFLOW_GUIDES.find((g) => g.keywords.some((k) => query.includes(k)) || query.includes(g.title.toLowerCase()));
  if (guide) return say(`**${guide.title}**\n\n${guide.steps.map((x, i) => `${i + 1}. ${x}`).join('\n')}`, { type: 'navigation', title: guide.category, route: guide.targetRoute, routeLabel: 'Open this page' });

  if (has('pending', 'waits for', 'waiting for', 'to approve', 'leave request') || (has('approval') && !has('step', 'limit'))) {
    const a = await getPendingApprovals(ctx.authHeader); const l = a.leaveRequests.length, e = a.expenses.length;
    if (!a.totalCount) return say('No leave or expenses are waiting for a decision.', { type: 'navigation', title: 'Leave', route: '/leave', routeLabel: 'Open Leave' });
    return say(`**${a.totalCount}** leave and expense ${a.totalCount === 1 ? 'request is' : 'requests are'} waiting for a decision. Orders and bills that wait for you are on the dashboard.`, { type: 'approvals', title: 'Waiting for a decision', approvalsData: a, route: l || !e ? '/leave' : '/expenses', routeLabel: l || !e ? 'Open Leave' : 'Open Expenses' }, ['Show urgent tasks', 'Show my tasks', 'Draft an email']);
  }

  if (has('task', 'to do', 'todo', 'assigned to me')) {
    const mine = has('my ', ' me'), urgent = has('urgent', 'high'); const tasks = await getTasksSummary({ priority: urgent ? 'High' : undefined, mine: mine ? ctx.userEmail : undefined }, ctx.authHeader); const what = `${urgent ? 'urgent ' : ''}open tasks`;
    if (!tasks.length) return say(mine ? `You have no ${what}.` : `There are no ${what}.`, { type: 'navigation', title: 'Tasks', route: '/tasks', routeLabel: 'Open Tasks' });
    return say(mine ? `Your ${what}, the nearest date first:` : `The ${what}, the nearest date first:`, { type: 'tasks', title: mine ? 'My tasks' : 'Open tasks', tasksData: tasks, route: '/tasks', routeLabel: 'Open Tasks' }, ['Show urgent tasks', 'What waits for approval?']);
  }

  const about = /(?:summari[sz]e|summary of|details of|tell me about|who is)\s+(?:the\s+)?(?:project|employee|client)?\s*(.+?)[?.!]*$/.exec(query)?.[1];
  if (about && about.length > 1) { const x = await summarizeParticularEntity(about, ctx.authHeader, MONEY_ROLES.includes(role)); return x ? say(`Here is what the records say about **${x.title}**:`, { type: 'summary', title: x.title, summaryData: x, route: x.actionLink?.href, routeLabel: x.actionLink?.label }) : say(`I found no project, employee or client called “${about}” that you can see.`); }

  if (has('where am i', 'this page', 'current page')) { const c = SYSTEM_ROUTES.find((r) => r.href === ctx.currentRoute); return c ? say(`You are on **${c.name}**. ${c.description}${c.actions ? `\n\n${c.actions.map((x) => `- ${x}`).join('\n')}` : ''}`) : say('I have no notes about this page.'); }

  const page = findBestMatchingRoute(query);
  if (page) { if (page.requiredRoles && !page.requiredRoles.includes(role)) return say(`**${page.name}** is not open to your role. Ask an administrator if you need it.`); return say(`**${page.name}**, under ${page.category}. ${page.description}`, { type: 'navigation', title: page.name, route: page.href, routeLabel: `Open ${page.name}` }); }

  if (process.env.GEMINI_API_KEY) { const r = await runGeminiAgent(ctx); if (r) return r; }
  return say(`Hello **${ctx.userName || 'there'}**. You can ask me:\n\n- where something is, such as “Where is payroll?”\n- how to do something, such as “How to run payroll”\n- about a record, such as “Tell me about” and a project name\n- what waits for approval, or for your tasks\n- to draft an email`);
}

function findBestMatchingRoute(query: string): RouteInfo | null {
  const clean = query.toLowerCase();

  // Exact or keyword matching
  let bestMatch: RouteInfo | null = null;
  let highestScore = 0;

  for (const route of SYSTEM_ROUTES) {
    let score = 0;

    if (clean === route.name.toLowerCase() || clean === route.href.replace('/', '')) {
      return route;
    }

    for (const kw of route.keywords) {
      if (clean.includes(kw)) {
        score += kw.length;
      }
    }

    if (score > highestScore) {
      highestScore = score;
      bestMatch = route;
    }
  }

  return highestScore >= 3 ? bestMatch : null;
}

function generateId(): string {
  return 'msg_' + Math.random().toString(36).substring(2, 9);
}
