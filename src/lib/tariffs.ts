import { supabase } from '@/integrations/supabase/client';
import { CLUB_CURRENCIES } from '@/lib/currency';

export interface ClubTariff {
  id: string;
  from_club: string;
  to_club: string;
  rate: number; // fraction, e.g. 0.15 for 15%
}

/** Every club that can have tariffs configured. */
export const TARIFF_CLUBS: string[] = CLUB_CURRENCIES.map((c) => c.club);

const key = (from?: string | null, to?: string | null) =>
  `${(from || '').trim().toLowerCase()}->${(to || '').trim().toLowerCase()}`;

export type TariffMap = Record<string, number>;

export async function fetchTariffs(): Promise<{ rows: ClubTariff[]; map: TariffMap }> {
  const { data } = await supabase.from('club_tariffs').select('*');
  const rows = ((data || []) as any[]).map((r) => ({
    id: r.id,
    from_club: r.from_club,
    to_club: r.to_club,
    rate: Number(r.rate),
  }));
  const map: TariffMap = {};
  rows.forEach((r) => {
    map[key(r.from_club, r.to_club)] = r.rate;
  });
  return { rows, map };
}

/** Tariff fraction for a route. Same club (or unknown route) = 0. */
const sameClub = (a?: string | null, b?: string | null) =>
  (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();

export function tariffRate(map: TariffMap, from?: string | null, to?: string | null): number {
  if (!from || !to) return 0;
  if (sameClub(from, to)) return 0;
  return map[key(from, to)] ?? 0;
}

/** Read a single tariff straight from the database (used at transfer time). */
export async function getTariffRate(from?: string | null, to?: string | null): Promise<number> {
  if (!from || !to || sameClub(from, to)) return 0;
  const { data } = await supabase
    .from('club_tariffs')
    .select('rate')
    .ilike('from_club', from.trim())
    .ilike('to_club', to.trim())
    .maybeSingle();
  return data ? Number((data as any).rate) : 0;
}

export async function saveTariff(from: string, to: string, rate: number): Promise<boolean> {
  const { error } = await supabase
    .from('club_tariffs')
    .upsert({ from_club: from, to_club: to, rate } as any, { onConflict: 'from_club,to_club' });
  if (error) {
    console.error('Error saving tariff:', error);
    return false;
  }
  return true;
}
