import { activityTitle, activityType, activityPayoutReason, csvCell, type ActivityItem } from '@/lib/freshData';

export type HistoryKind = 'all' | 'sent' | 'received' | 'sale' | 'internal' | 'reversal';
export type HistoryFilters = { query: string; kind: HistoryKind; from: string; to: string };
export type HistoryCursor = { created_at: string; id: string; as_of: string; snapshot_id?: string; offset?: number };
export type HistoryItem = ActivityItem & { reversal_reference?: string | null; reversed_request_id?: string | null; reversal_status?: string | null };
export type HistoryPage = { items: HistoryItem[]; next_cursor: HistoryCursor | null; total_count: number; as_of: string };

export function historyRequest(filters: HistoryFilters, cursor: HistoryCursor | null = null, limit = 50) {
  const boundary = (value: string, exclusive: boolean) => {
    if (!value) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Choose a valid date.');
    const date = new Date(value + 'T00:00:00');
    if (!Number.isFinite(date.getTime()) || date.getFullYear() !== Number(value.slice(0,4)) || date.getMonth()+1 !== Number(value.slice(5,7)) || date.getDate() !== Number(value.slice(8,10))) throw new Error('Choose a valid date.');
    if (exclusive) date.setDate(date.getDate() + 1);
    return date.toISOString();
  };
  if (filters.from && filters.to && filters.from > filters.to) throw new Error('The end date must be on or after the start date.');
  return { p_query: filters.query.trim(), p_kind: filters.kind, p_from: boundary(filters.from, false), p_to: boundary(filters.to, true), p_cursor: cursor, p_limit: limit };
}

export function historyCategory(item: HistoryItem): string {
  if (item.reversal_status === 'reversal' || /reversal|reversed/.test(item.kind)) return 'Reversal';
  if (/^(card|bank)_(deposit|withdraw|funding|transfer|move)|^card_fund|^bank_fund/.test(item.kind)) return 'Internal move';
  const type = activityType(item);
  return type === 'sale' ? 'Sale' : type === 'sent' ? 'Sent' : 'Received';
}

export function historyStatus(item: HistoryItem): string {
  return item.reversal_status === 'reversed' ? 'Reversed' : 'Completed';
}

export function historyReference(item: HistoryItem): string {
  return item.public_reference || (item.request_id || item.id).slice(0, 8).toUpperCase();
}

export function historyCsv(items: HistoryItem[]): string {
  const headings = ['Date (UTC)', 'Description', 'Category', 'Status', 'Amount (CRS)', 'Public reference', 'Request ID', 'Entry ID', 'Payout reason', 'Reversal reference', 'Original request ID'];
  const rows = items.map(item => [
    new Date(item.created_at).toISOString(), activityTitle(item), historyCategory(item), historyStatus(item), item.delta_crs,
    item.public_reference || '', item.request_id || '', item.id, activityPayoutReason(item) || '', item.reversal_reference || '', item.reversed_request_id || '',
  ]);
  // Keep validated money cells numeric for spreadsheets. Prefixing every
  // negative number with an apostrophe makes SUM silently ignore withdrawals.
  // Free text still uses formula-safe csvCell escaping.
  return [headings.map(csvCell).join(','), ...rows.map(row => row.map((value, index) => {
    if (index !== 4) return csvCell(value);
    if (!/^-?\d{1,24}(?:\.\d{1,2})?$/.test(String(value))) throw new Error('An invalid monetary value prevented this export.');
    return '"' + value + '"';
  }).join(','))].join('\r\n');
}

/** Fetch every page of the same server snapshot; never export just the visible first page. */
export async function collectHistoryPages(read: (cursor: HistoryCursor | null) => Promise<HistoryPage>, isCurrent: () => boolean = () => true): Promise<HistoryItem[]> {
  const items: HistoryItem[] = [];
  const ids = new Set<string>(), cursors = new Set<string>();
  let cursor: HistoryCursor | null = null;
  let asOf: string | null = null;
  do {
    if (!isCurrent()) throw new Error('Export cancelled because the account or filters changed.');
    const page = await read(cursor);
    if (!isCurrent()) throw new Error('Export cancelled because the account or filters changed.');
    if (!page || !Array.isArray(page.items) || !page.as_of) throw new Error('History is unavailable. Try the export again.');
    if (asOf && page.as_of !== asOf) throw new Error('The history snapshot changed. Try the export again.');
    asOf = page.as_of;
    for (const item of page.items) {
      if (ids.has(item.id)) throw new Error('History pages overlapped. Try the export again.');
      ids.add(item.id); items.push(item);
    }
    cursor = page.next_cursor;
    if (cursor) {
      const key = JSON.stringify(cursor);
      if (cursors.has(key) || cursor.as_of !== asOf) throw new Error('History pagination could not be completed. Try the export again.');
      cursors.add(key);
    }
  } while (cursor);
  return items;
}
