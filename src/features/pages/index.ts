import type { ComponentType } from 'react';
import { Balance, CashFlow, Compare, CostCodes, EarnedValue, Progress } from './cost';
import { Alerts, AuditTrail, Board, Compliance, Team, Tower } from './control';
export interface PageProps { projectId: string; canWrite: boolean }
export const PAGES: Record<string, { view: ComponentType<PageProps>; project: boolean }> = {
  'cost-codes': { view: CostCodes, project: false }, compare: { view: Compare, project: true }, 'cash-flow': { view: CashFlow, project: false }, 'earned-value': { view: EarnedValue, project: false }, balance: { view: Balance, project: true }, progress: { view: Progress, project: true },
  tower: { view: Tower, project: false }, alerts: { view: Alerts, project: false }, team: { view: Team, project: true }, 'audit-trail': { view: AuditTrail, project: false }, compliance: { view: Compliance, project: false }, board: { view: Board, project: true },
};
