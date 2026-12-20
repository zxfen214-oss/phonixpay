import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDownLeft, CheckCircle2, ExternalLink, MessageSquare, RefreshCw, Wifi } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatCRS } from '@/lib/freshData';
import { merchantRead } from '@/lib/merchant';
import { mergeCitizenReports, type CitizenReport, type CommunityFeed } from '@/lib/community';

const SOURCE_URL = 'https://constatistics.lovable.app';

function statisticsSource(value: string | undefined): string {
  try {
    const url = new URL(value || SOURCE_URL);
    return url.origin === SOURCE_URL && !url.username && !url.password ? url.href : SOURCE_URL;
  } catch {
    return SOURCE_URL;
  }
}

function timestamp(value: string | null, timezone: string, includeDate = true): string {
  if (!value) return 'Not available';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Not available';
  return date.toLocaleString('en-US', {
    ...(includeDate ? { month: 'short', day: 'numeric' } as const : {}),
    hour: 'numeric', minute: '2-digit', timeZone: timezone,
  });
}

function metricValue(value: number, unit: string): string {
  if (!Number.isFinite(Number(value))) return 'Not available';
  const formatted = Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 });
  return unit === '%' ? `${formatted}%` : `${formatted}${unit ? ` ${unit}` : ''}`;
}

function handle(value: string): string {
  return `@${value.replace(/^@/, '')}`;
}

export default function Community({ userId }: { userId: string }) {
  const [feed, setFeed] = useState<CommunityFeed | null>(null);
  const [reports, setReports] = useState<CitizenReport[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [pageError, setPageError] = useState('');
  const scope = useRef(0);
  const active = useRef(false);
  const inFlight = useRef(false);
  const pageInFlight = useRef(false);
  const expanded = useRef(false);
  const feedRef = useRef<CommunityFeed | null>(null);

  const refresh = useCallback(async () => {
    if (!active.current || inFlight.current) return;
    if (!navigator.onLine) {
      setError('You are offline. Reconnect to refresh your community.');
      setLoading(false);
      return;
    }
    const requestScope = scope.current;
    inFlight.current = true;
    setRefreshing(true);
    try {
      const data = await merchantRead<CommunityFeed | { enabled: false }>('phonix_community_feed', { p_limit: 40, p_before: null });
      if (!active.current || requestScope !== scope.current) return;
      if (data?.enabled !== true) {
        feedRef.current = null;
        setFeed(null);
        setReports([]);
        setNextCursor(null);
        setError('Community is available to participating city accounts.');
        return;
      }
      feedRef.current = data;
      setFeed(data);
      setReports(current => expanded.current ? mergeCitizenReports(current, data.reports) : data.reports);
      if (!expanded.current) setNextCursor(data.next_cursor);
      setError('');
    } catch {
      if (active.current && requestScope === scope.current) {
        setError(feedRef.current ? 'Could not refresh. The community activity below may be out of date.' : 'Could not load your community. Please try again.');
      }
    } finally {
      if (active.current && requestScope === scope.current) {
        inFlight.current = false;
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [userId]);

  useEffect(() => {
    scope.current++;
    active.current = true;
    inFlight.current = false;
    pageInFlight.current = false;
    expanded.current = false;
    feedRef.current = null;
    setFeed(null);
    setReports([]);
    setNextCursor(null);
    setLoading(true);
    setLoadingMore(false);
    setError('');
    setPageError('');
    void refresh();
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    const interval = window.setInterval(onVisible, 30000);
    window.addEventListener('focus', onVisible);
    window.addEventListener('online', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active.current = false;
      scope.current++;
      window.clearInterval(interval);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('online', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  async function loadMore() {
    if (!nextCursor || pageInFlight.current || !active.current) return;
    const requestScope = scope.current;
    pageInFlight.current = true;
    expanded.current = true;
    setLoadingMore(true);
    setPageError('');
    try {
      const data = await merchantRead<CommunityFeed | { enabled: false }>('phonix_community_feed', { p_limit: 40, p_before: nextCursor });
      if (!active.current || requestScope !== scope.current) return;
      if (data?.enabled !== true) {
        feedRef.current = null;
        setFeed(null);
        setReports([]);
        setNextCursor(null);
        setError('Community is available to participating city accounts.');
        return;
      }
      setReports(current => mergeCitizenReports(current, data.reports));
      setNextCursor(data.next_cursor);
    } catch {
      if (active.current && requestScope === scope.current) setPageError('Could not load older reports. Please try again.');
    } finally {
      if (active.current && requestScope === scope.current) {
        pageInFlight.current = false;
        setLoadingMore(false);
      }
    }
  }

  const timezone = feed?.timezone || 'Asia/Karachi';
  const metrics = [...(feed?.stats.metrics || [])].sort((a, b) => (a.score ?? 101) - (b.score ?? 101));

  return (
    <div className="p-4 md:p-8 max-w-4xl mx-auto space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-foreground">Community</h1>
          <p className="text-sm text-muted-foreground mt-1">{feed ? `${feed.city_name} · Citizen reports and local payments` : 'Citizen reports and local payments'}</p>
        </div>
        <HapticButton variant="outline" size="sm" className="shrink-0 rounded-xl" disabled={refreshing} onClick={() => void refresh()}>
          <RefreshCw className={`w-4 h-4 mr-2 ${refreshing ? 'animate-spin motion-reduce:animate-none' : ''}`} aria-hidden />Refresh
        </HapticButton>
      </div>

      {error && <p role="alert" className="rounded-xl border border-destructive/30 p-4 text-sm text-destructive">{error}</p>}

      {loading ? <div role="status" aria-label="Loading community" className="space-y-3">
        <div className="grid grid-cols-2 gap-3">{[0, 1].map(item => <div key={item} className="glass-card rounded-2xl p-5 h-28 animate-pulse motion-reduce:animate-none"><div className="h-3 w-2/3 rounded bg-muted" /><div className="h-7 w-1/2 rounded bg-muted mt-4" /></div>)}</div>
        {[0, 1, 2].map(item => <div key={item} className="glass-card rounded-2xl p-5 h-32 animate-pulse motion-reduce:animate-none"><div className="h-4 w-1/3 rounded bg-muted" /><div className="h-3 w-full rounded bg-muted mt-5" /><div className="h-3 w-2/3 rounded bg-muted mt-2" /></div>)}
        <span className="sr-only">Loading community…</span>
      </div> : feed && <>
        <div className="grid grid-cols-2 gap-3">
          <section className="glass-card rounded-2xl p-4 md:p-5 space-y-2">
            <p className="text-xs text-muted-foreground flex items-center gap-1.5"><ArrowDownLeft className="h-4 w-4 text-success" aria-hidden />NPC payments today</p>
            <p className="text-xl md:text-2xl font-bold text-success tabular-nums break-words">{formatCRS(feed.today.received_crs)} <span className="text-xs font-semibold">CRS</span></p>
            <p className="text-xs text-muted-foreground">Added to your wallet</p>
          </section>
          <section className="glass-card rounded-2xl p-4 md:p-5 space-y-2">
            <p className="text-xs text-muted-foreground flex items-center gap-1.5"><Wifi className="h-4 w-4 text-primary" aria-hidden />Tap to Pay</p>
            <p className="text-xl md:text-2xl font-bold text-foreground tabular-nums">{feed.today.transaction_count.toLocaleString('en-US')}</p>
            <p className="text-xs text-muted-foreground">Individual payments today</p>
          </section>
        </div>

        <div className="glass-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
          <p className="text-muted-foreground">Daily range <span className="font-semibold text-foreground">{formatCRS(feed.daily_min_crs)}–{formatCRS(feed.daily_max_crs)} CRS</span></p>
          <p className="text-muted-foreground">Today's target <span className="font-semibold text-foreground">{formatCRS(feed.today.target_crs)} CRS</span></p>
          <p className="text-muted-foreground">Resets at midnight · {timezone === 'Asia/Karachi' ? 'Pakistan time' : timezone}</p>
        </div>

        <section className="glass-card rounded-2xl p-4 md:p-5 space-y-3" aria-labelledby="community-statistics-title">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <h2 id="community-statistics-title" className="font-semibold text-foreground">City statistics</h2>
            <a href={statisticsSource(feed.stats.source_url)} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-primary inline-flex items-center gap-1 hover:underline">CON Statistics<ExternalLink className="h-3 w-3" aria-hidden /></a>
          </div>
          {feed.stats.status === 'unavailable' ? <p className="text-sm text-muted-foreground">City statistics are temporarily unavailable. New reports will appear once the source is available.</p> : <>
            {feed.stats.status === 'stale' && <p role="status" className="text-xs text-amber-600">Showing the last available statistics. New reports are paused until the source refreshes.</p>}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {metrics.map(metric => <div key={metric.key} className="rounded-xl bg-muted/40 p-3 min-w-0">
                <p className="text-xs text-muted-foreground break-words">{metric.label}</p>
                <p className="text-sm font-semibold text-foreground mt-1 tabular-nums break-words">{metricValue(metric.value, metric.unit)}</p>
              </div>)}
            </div>
          </>}
          <div className="space-y-1 text-xs text-muted-foreground">
            {feed.stats.fetched_at && <p>{feed.stats.automatic_sync === false ? 'Snapshot recorded ' : 'Checked '}{timestamp(feed.stats.fetched_at, timezone)}{feed.stats.observed_at ? ` · Source updated ${timestamp(feed.stats.observed_at, timezone)}` : ''}</p>}
            {feed.stats.automatic_sync === false && <>
              <p className="font-medium">Snapshot · automatic refresh pending</p>
              {feed.stats.sync_note && <p>{feed.stats.sync_note}</p>}
            </>}
          </div>
        </section>

        <Tabs defaultValue="citizens" className="w-full">
          <TabsList className="w-full grid grid-cols-2 mb-4">
            <TabsTrigger value="citizens" className="gap-1.5"><MessageSquare className="h-4 w-4" aria-hidden />Citizens</TabsTrigger>
            <TabsTrigger value="payments" className="gap-1.5"><Wifi className="h-4 w-4" aria-hidden />Tap to Pay</TabsTrigger>
          </TabsList>
          <TabsContent value="citizens" className="space-y-3">
            <p className="text-xs text-muted-foreground">AI citizens respond to the city's published statistics. Each report includes the statistic behind it.</p>
            {reports.length === 0 ? <div className="glass-card rounded-2xl p-8 text-center space-y-2">
              <MessageSquare className="h-7 w-7 mx-auto text-muted-foreground" aria-hidden />
              <p className="font-medium text-foreground">No citizen reports yet</p>
              <p className="text-sm text-muted-foreground">Reports will appear here as citizens respond to city statistics.</p>
            </div> : reports.map(report => <article key={report.id} className="glass-card rounded-2xl p-4 md:p-5 space-y-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center font-semibold text-sm shrink-0" aria-hidden>{report.username.replace(/^@/, '').slice(0, 2).toUpperCase()}</div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <p className="text-sm font-semibold text-foreground break-all">{handle(report.username)}</p>
                    <span className="text-[10px] rounded-full bg-primary/10 text-primary px-2 py-0.5 font-medium">AI citizen</span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1"><time dateTime={report.created_at}>{timestamp(report.created_at, timezone)}</time> · {feed.city_name}</p>
                </div>
              </div>
              <p className="text-sm text-foreground leading-relaxed whitespace-pre-wrap break-words">{report.body}</p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className={`text-[10px] font-medium rounded-full px-2 py-1 ${report.sentiment === 'concern' ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400' : report.sentiment === 'positive' ? 'bg-success/10 text-success' : 'bg-muted text-muted-foreground'}`}>{report.sentiment === 'concern' ? 'Needs attention' : report.sentiment === 'positive' ? 'Positive feedback' : 'City feedback'}</span>
                <span className="text-xs text-muted-foreground">{report.metric_label}: <span className="font-medium text-foreground">{metricValue(report.metric_value, report.metric_unit)}</span></span>
              </div>
              {report.source_observed_at && <p className="text-[10px] text-muted-foreground">Based on statistics updated {timestamp(report.source_observed_at, timezone)}</p>}
            </article>)}
            {pageError && <p role="alert" className="text-sm text-destructive">{pageError}</p>}
            {nextCursor && <HapticButton variant="outline" className="w-full rounded-xl" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? 'Loading reports…' : 'Load older reports'}</HapticButton>}
          </TabsContent>
          <TabsContent value="payments" className="space-y-3">
            <p className="text-xs text-muted-foreground">Individual AI NPC payments arrive throughout the day and also appear in your account activity.</p>
            {feed.payments.length === 0 ? <div className="glass-card rounded-2xl p-8 text-center space-y-2">
              <Wifi className="h-7 w-7 mx-auto text-muted-foreground" aria-hidden />
              <p className="font-medium text-foreground">Waiting for the next tap</p>
              <p className="text-sm text-muted-foreground">NPC payments arrive automatically, including while you are signed out.</p>
            </div> : feed.payments.map(payment => <article key={payment.id} className="glass-card rounded-2xl p-4 flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-success/10 flex items-center justify-center shrink-0"><Wifi className="w-4 h-4 text-success" aria-hidden /></div>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-sm font-semibold text-foreground break-all">{handle(payment.username)}</p>
                <p className="text-xs text-muted-foreground">AI NPC · Tap to Pay</p>
                <p className="text-xs text-muted-foreground"><time dateTime={payment.created_at}>{timestamp(payment.created_at, timezone)}</time></p>
                {payment.public_reference && <p className="text-[10px] text-muted-foreground break-all">{payment.public_reference}</p>}
              </div>
              <div className="text-right shrink-0 space-y-1">
                <p className="font-semibold text-sm text-success tabular-nums">+{formatCRS(payment.amount_crs)} <span className="text-[10px]">CRS</span></p>
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-success"><CheckCircle2 className="w-3 h-3" aria-hidden />Received</span>
              </div>
            </article>)}
          </TabsContent>
        </Tabs>
      </>}
    </div>
  );
}
