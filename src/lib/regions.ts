import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
/** Canonical region codes. Historical RSC and RLC accounts belong to RCC. */
export const REGIONS = ["CC", "ADB", "IQ", "QI", "NEX", "HUZ", "MLC", "SUS", "RCC"] as const;
export function normalizeRegion(value: string): string {
  const code = value.trim().replace(/\s+City$/i, "").toUpperCase();
  return code === "RSC" || code === "RLC" ? "RCC" : code;
}
export const isRetiredRegion = (value: string) => ['CR','BCC','CV','NMC'].includes(normalizeRegion(value));
export function regionLabel(value: string): string { return `${normalizeRegion(value)} City`; }

let cached: string[] = [...REGIONS], fetchedAt = 0, inFlight: Promise<void> | null = null;
const subscribers = new Set<() => void>();
async function loadRegions() {
  if (inFlight) return inFlight;
  if (Date.now() - fetchedAt < 300000) return;
  inFlight = (async () => {
    try {
      const { data, error } = await (supabase as any).rpc('phonix_regions');
      if (error || !Array.isArray(data)) return;
      cached = [...new Set<string>(data.filter((r: any) => r.enabled !== false && !isRetiredRegion(r.code)).map((r: any) => normalizeRegion(r.code)))];
      fetchedAt = Date.now(); subscribers.forEach(listener => listener());
    } finally { inFlight = null; }
  })();
  return inFlight;
}
if (typeof window !== 'undefined') window.addEventListener('phonix-operation-completed', (event: Event) => {
  if ((event as CustomEvent).detail?.kind === 'admin_region_save') { fetchedAt = 0; void loadRegions().catch(() => {}); }
});
export function useRegions() {
  const [regions, setRegions] = useState(cached);
  useEffect(() => {
    const update = () => setRegions(cached);
    subscribers.add(update); update(); void loadRegions().catch(() => {});
    return () => { subscribers.delete(update); };
  }, []);
  return regions;
}
