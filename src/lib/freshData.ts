export type FreshAccount = {
  id?: string; username: string; email: string; region: string; balance: string;
  role: "admin" | "user"; account_type?: "checking" | "business"; status?: string;
  created_at?: string; avatar_url?: string | null; is_crs_manager?: boolean;
};
export type ActivityItem = {
  id: string; request_id?: string; public_reference?: string; kind: string; delta_crs: string; balance_crs: string;
  created_at: string; description?: string; reason?: string; counterparty?: string; type?: "sent" | "received" | "sale";
};
export type FreshActivity = { credits_crs: string; debits_crs: string; items: ActivityItem[] };
/** Format a database decimal without converting it to a floating point number. */
export function formatCRS(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  const [whole, fraction] = String(value).split(".");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (fraction ? "." + fraction : "");
}
export function activityType(item: ActivityItem): "sent" | "received" | "sale" {
  if (item.type) return item.type;
  if (!item.delta_crs.startsWith("-") && /sale|checkout_received|merchant_settlement/.test(item.kind)) return "sale";
  return item.delta_crs.startsWith("-") ? "sent" : "received";
}
export function activityTitle(item: ActivityItem): string {
  if (item.kind === "admin_payout" || item.kind === "treasury_funding") return "Received from PhonixPay Payout";
  if (item.description) return item.description;
  const labels: Record<string, string> = {
    transfer_sent: "Payment sent", transfer_received: "Payment received",
    card_deposit: "Added funds to card", card_withdraw: "Withdrew card funds",
    stock_buy: "Stock purchase", stock_sell: "Stock sale", admin_adjustment: "Admin balance adjustment",
    balance_restore: "Restored balance", loan_disbursement: "Loan received", loan_repayment: "Loan repayment",
    bill_payment: "Bill payment", checkout_payment: "Checkout payment", checkout_sale: "Checkout sale",
    payroll_sent: "Payroll payment", payroll_received: "Salary received",
  };
  return labels[item.kind] || item.kind.replace(/_/g, " ").replace(/^./, s => s.toUpperCase());
}
export function activityPayoutReason(item: ActivityItem): string | undefined {
  return item.kind === "admin_payout" ? item.reason || item.description || undefined : undefined;
}
export function csvCell(value: unknown): string {
  const text = String(value ?? "");
  return '"' + (/^[=+\-@\t\r]/.test(text) ? "'" : "") + text.replaceAll('"', '""') + '"';
}
