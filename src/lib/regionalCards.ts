import { supabase } from '@/integrations/supabase/client';
// Card artwork is served as static files from /public/card-art (stable product ID -> image).
// Previously these were Lovable CDN pointers (src/assets/*.png.asset.json), which only resolve on Lovable hosting.
export const CARD_ART: Record<string, string> = {
  huz: '/card-art/huz-card.png',
  mlc: '/card-art/mlc-card.png',
  iq: '/card-art/iq-card.png',
  rsc: '/card-art/rcc-card.png',
  cc: '/card-art/cc-card.png',
  'msb-credit': '/card-art/msb-credit.webp',
  'msb-debit': '/card-art/msb-debit.webp',
  'msb-platinum': '/card-art/msb-platinum.webp',
  'msb-business': '/card-art/msb-business.webp',
};
export interface CardProduct { id: string; region: string; name: string; price_usd: number; network: string; cashback_percent: number; discount_percent: number; benefits: string; is_active: boolean }
export async function fetchCardProducts(): Promise<CardProduct[]> {
 const { data, error } = await supabase.from('card_products').select('*').order('price_usd');
 if (error) throw error;
 return data || [];
}
