export type CommunityAccess = {
  enabled: boolean;
  city_code?: string;
  city_name?: string;
};

export type CommunityMetric = {
  key: string;
  label: string;
  value: number;
  unit: string;
  score: number | null;
  direction: 'higher' | 'lower' | 'neutral';
};

export type CitizenReport = {
  id: string;
  username: string;
  body: string;
  metric_key: string;
  metric_label: string;
  metric_value: number;
  metric_unit: string;
  sentiment: 'concern' | 'positive' | 'neutral';
  created_at: string;
  source_observed_at: string | null;
};

export type CommunityPayment = {
  id: string;
  username: string;
  amount_crs: string;
  created_at: string;
  public_reference: string | null;
};

export type CommunityFeed = {
  enabled: true;
  city_code: string;
  city_name: string;
  timezone: string;
  daily_min_crs: string;
  daily_max_crs: string;
  today: {
    date: string;
    target_crs: string;
    received_crs: string;
    transaction_count: number;
  };
  stats: {
    source_url: string;
    fetched_at: string | null;
    observed_at: string | null;
    status: 'fresh' | 'stale' | 'unavailable';
    automatic_sync?: boolean;
    sync_note?: string | null;
    metrics: CommunityMetric[];
  };
  reports: CitizenReport[];
  payments: CommunityPayment[];
  next_cursor: string | null;
};

export function mergeCitizenReports(current: CitizenReport[], incoming: CitizenReport[]): CitizenReport[] {
  const unique = new Map(current.map(report => [report.id, report]));
  for (const report of incoming) unique.set(report.id, report);
  return [...unique.values()].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
}
