export interface RestoredCard {
  id: string;
  product_id: string | null;
  artwork_url?: string | null;
  balance: string;
  is_active: boolean;
  type: string;
  nickname: string;
  color: string;
  card_number: string;
  expiry_month: string;
  expiry_year: string;
  cvv: string;
  cardholder_name: string;
  is_imported: boolean;
  created_at: string;
  spent_crs: string;
  cashback_crs: string;
  discounted_crs: string;
  payments_count: number;
  last_spent_at: string | null;
}

export interface RestoredCardProduct {
  id: string;
  region: string;
  name: string;
  price_crs: string;
  network: string;
  cashback_percent: string;
  discount_percent: string;
  benefits: string;
  is_active: boolean;
  artwork_url?: string | null;
}

export interface RestoredBank {
  id: string;
  bank_name: string;
  balance_crs: string;
  account_type: 'checking' | 'savings';
  created_at: string;
  active: boolean;
}
