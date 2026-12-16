import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
/** Canonical region codes. Historical RSC and RLC accounts belong to RCC. */
export const REGIONS = ["CC", "ADB", "IQ", "QI", "NEX", "BCC", "HUZ", "CV", "MLC", "NMC", "CR", "SUS", "RCC"] as const;
export function normalizeRegion(value: string): string {
  const code = value.trim().replace(/\s+City$/i, "").toUpperCase();
  return code === "RSC" || code === "RLC" ? "RCC" : code;
}
export function regionLabel(value: string): string { return `${normalizeRegion(value)} City`; }

export function useRegions() {
  const [regions, setRegions] = useState<string[]>([...REGIONS]);
  useEffect(() => {
    let active = true;
    (supabase as any).rpc('phonix_regions').then(({ data, error }: any) => {
      if (!active || error || !Array.isArray(data)) return;
      setRegions(data.filter((r: any) => r.enabled !== false).map((r: any) => normalizeRegion(r.code)));
    });
    return () => { active = false; };
  }, []);
  return regions;
}
