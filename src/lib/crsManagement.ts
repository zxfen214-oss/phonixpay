export const CRS_FUNDING_LIMIT_CRS = 10_000_000;
export const CRS_FUNDING_WINDOW_MS = 3 * 60 * 60 * 1000;

export const remainingCrsFundingLimit = (usedInWindow: number): number =>
  Math.max(0, CRS_FUNDING_LIMIT_CRS - (Number.isFinite(usedInWindow) ? usedInWindow : 0));

export const canFundWithinThreeHourLimit = (usedInWindow: number, requested: number): boolean =>
  Number.isFinite(usedInWindow) &&
  Number.isFinite(requested) &&
  requested > 0 &&
  usedInWindow >= 0 &&
  usedInWindow + requested <= CRS_FUNDING_LIMIT_CRS;

export interface CRSManagerOperation {
  id: string;
  operation_type: string;
  amount_crs: number;
  amount_local: number;
  reason: string;
  transaction_id: string | null;
  target_username: string | null;
  created_at: string;
}

export interface CRSManagerDashboard {
  current_usd_rate: number;
  treasury_available_crs: number;
  total_printed_crs: number;
  total_funded_crs: number;
  funded_last_3h_crs: number;
  funding_limit_crs: number;
  funding_remaining_crs: number;
  operations: CRSManagerOperation[];
}