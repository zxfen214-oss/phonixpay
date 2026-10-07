import { supabase } from '@/integrations/supabase/client';
import huz from '@/assets/huz-card.png.asset.json';
import mlc from '@/assets/mlc-card.png.asset.json';
import iq from '@/assets/iq-card.png.asset.json';
import rsc from '@/assets/rsc-card.png.asset.json';
import cc from '@/assets/cc-card.png.asset.json';
export const CARD_ART: Record<string, string> = { huz: huz.url, mlc: mlc.url, iq: iq.url, rsc: rsc.url, cc: cc.url };
export interface CardProduct { id: string; region: string; name: string; price_usd: number; network: string; cashback_percent: number; discount_percent: number; benefits: string; is_active: boolean }
export async function fetchCardProducts(): Promise<CardProduct[]> {
 const { data, error } = await supabase.from('card_products').select('*').order('price_usd');
 if (error) throw error;
 return data || [];
}
