import { supabase } from '@/lib/supabase/client';

export type ApprovalDocType = 'PR' | 'PO' | 'PAYMENT' | 'VARIATION' | 'INVOICE';

export interface IndianTaxInput {
  taxableAmount: number;
  gstRate: number;
  isInterstate: boolean;
  tdsRate?: number;
}

export interface IndianTaxBreakdown {
  taxableAmount: number;
  cgstRate: number;
  cgstAmount: number;
  sgstRate: number;
  sgstAmount: number;
  igstRate: number;
  igstAmount: number;
  totalGst: number;
  tdsRate: number;
  tdsAmount: number;
  grossWithGst: number;
  netPayable: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function computeIndianTax(input: IndianTaxInput): IndianTaxBreakdown {
  const taxable = round2(Math.max(0, input.taxableAmount));
  const gstRate = Math.max(0, input.gstRate);
  const tdsRate = Math.max(0, input.tdsRate ?? 0);

  let cgstRate = 0;
  let cgstAmount = 0;
  let sgstRate = 0;
  let sgstAmount = 0;
  let igstRate = 0;
  let igstAmount = 0;

  if (input.isInterstate) {
    igstRate = gstRate;
    igstAmount = round2(taxable * (igstRate / 100));
  } else {
    cgstRate = round2(gstRate / 2);
    sgstRate = round2(gstRate / 2);
    cgstAmount = round2(taxable * (cgstRate / 100));
    sgstAmount = round2(taxable * (sgstRate / 100));
  }

  const totalGst = round2(cgstAmount + sgstAmount + igstAmount);
  const tdsAmount = round2(taxable * (tdsRate / 100));
  const grossWithGst = round2(taxable + totalGst);
  const netPayable = round2(grossWithGst - tdsAmount);

  return {
    taxableAmount: taxable,
    cgstRate,
    cgstAmount,
    sgstRate,
    sgstAmount,
    igstRate,
    igstAmount,
    totalGst,
    tdsRate,
    tdsAmount,
    grossWithGst,
    netPayable,
  };
}

interface ApprovalTier {
  min: number;
  max: number | null;
  roles: string[];
}

const DEFAULT_RULES: Record<ApprovalDocType, ApprovalTier[]> = {
  PR: [
    { min: 0, max: 50_000, roles: ['PROJECT_MANAGER'] },
    { min: 50_000.01, max: 500_000, roles: ['PROJECT_MANAGER'] },
    { min: 500_000.01, max: 2_500_000, roles: ['PROJECT_MANAGER', 'DIRECTOR'] },
    { min: 2_500_000.01, max: null, roles: ['PROJECT_MANAGER', 'DIRECTOR'] },
  ],
  PO: [
    { min: 0, max: 50_000, roles: ['PROJECT_MANAGER'] },
    { min: 50_000.01, max: 500_000, roles: ['PROJECT_MANAGER', 'PURCHASE_HEAD'] },
    { min: 500_000.01, max: 2_500_000, roles: ['PROJECT_MANAGER', 'DIRECTOR'] },
    { min: 2_500_000.01, max: null, roles: ['DIRECTOR', 'MD'] },
  ],
  PAYMENT: [
    { min: 0, max: 50_000, roles: ['ACCOUNTS_HEAD'] },
    { min: 50_000.01, max: 500_000, roles: ['ACCOUNTS_HEAD', 'PROJECT_MANAGER'] },
    { min: 500_000.01, max: 2_500_000, roles: ['DIRECTOR'] },
    { min: 2_500_000.01, max: null, roles: ['DIRECTOR', 'MD'] },
  ],
  INVOICE: [
    { min: 0, max: 2_500_000, roles: ['ACCOUNTS_HEAD'] },
    { min: 2_500_000.01, max: null, roles: ['ACCOUNTS_HEAD', 'DIRECTOR'] },
  ],
  VARIATION: [
    { min: 0, max: 50_000, roles: ['PROJECT_MANAGER'] },
    { min: 50_000.01, max: 500_000, roles: ['PROJECT_MANAGER', 'QS'] },
    { min: 500_000.01, max: 2_500_000, roles: ['DIRECTOR'] },
    { min: 2_500_000.01, max: null, roles: ['DIRECTOR', 'MD'] },
  ],
};

export function getRequiredApproversLocal(
  docType: ApprovalDocType,
  amount: number,
  isOverrun = false
): string[] {
  const tiers = DEFAULT_RULES[docType];
  const idx = tiers.findIndex(
    (t) => amount >= t.min && (t.max === null || amount <= t.max)
  );
  if (idx === -1) return ['DIRECTOR', 'MD'];
  if (isOverrun && idx < tiers.length - 1) {
    return tiers[idx + 1].roles;
  }
  return tiers[idx].roles;
}

export async function fetchRequiredApprovers(
  docType: ApprovalDocType,
  amount: number,
  isOverrun = false
): Promise<string[]> {
  const { data, error } = await supabase.rpc('fn_get_required_approvers', {
    p_doc_type: docType,
    p_amount: amount,
    p_is_overrun: isOverrun,
  });
  if (error || !Array.isArray(data)) {
    return getRequiredApproversLocal(docType, amount, isOverrun);
  }
  return data as string[];
}

/** Next free document number across every project, such as RA-2026-004. */
export async function nextDocNumber(table: string, prefix: string): Promise<string> {
  const { data, error } = await supabase.rpc('next_doc_number', { p_table: table, p_prefix: prefix });
  if (error) throw error;
  return data as string;
}
