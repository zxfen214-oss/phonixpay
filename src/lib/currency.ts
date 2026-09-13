// Club currency system (September 2026 data)
// Each club has its own domestic currency used for personal balances and transfers.
// CRS remains the global currency for stocks, checkouts and other platform activity.

export interface ClubCurrency {
  club: string;      // canonical club name
  code: string;      // short code shown next to amounts
  name: string;      // full currency name
  symbol: string;    // symbol shown in front of amounts
  gdp: number;       // club GDP in USD
  usd: number;       // value of 1 unit in USD
}

export const CLUB_CURRENCIES: ClubCurrency[] = [
  { club: 'IQ City',  code: 'IQL', name: 'IQ Lira',      symbol: '₺',   gdp: 534_000, usd: 0.00000100 },
  { club: 'CC City',  code: 'CCD', name: 'CC Dirham',    symbol: 'د.إ', gdp: 500_000, usd: 0.00000094 },
  { club: 'SUS City', code: 'SUS', name: 'SUS Pound',    symbol: '£',   gdp: 450_000, usd: 0.00000084 },
  { club: 'RLC City', code: 'RLD', name: 'RLC Dinaar',   symbol: 'د.ع', gdp: 380_000, usd: 0.00000071 },
  { club: 'MLC City', code: 'MLE', name: 'MLC Euros',    symbol: '€',   gdp: 343_000, usd: 0.00000064 },
  { club: 'ADB City', code: 'ADB', name: 'ADB Dollars',  symbol: '$',   gdp: 150_000, usd: 0.00000028 },
  { club: 'HUZ City', code: 'HUZ', name: 'HUZ Currency', symbol: '₣',   gdp: 120_000, usd: 0.00000022 },
  // 1 CCD = 182 QI Yen  ->  QI usd = CC usd / 182
  { club: 'QI City',  code: 'QIY', name: 'QI Yen',       symbol: '¥',   gdp: 2_747,   usd: 0.00000094 / 182 },
];

/* --------------------------------- Taxes --------------------------------- */

/** PhonixPay tax applied to every transaction. */
export const PHONIXPAY_TAX_RATE = 0.0085;
/** Extra fee when money crosses between two different club regions. */
export const CONVERSION_FEE_RATE = 0.01;
/** Service fee on transactions worth more than SERVICE_FEE_CRS_THRESHOLD CRS. */
export const SERVICE_FEE_RATE = 0.015;
export const SERVICE_FEE_CRS_THRESHOLD = 50_000;
/** Treasury account that collects every fee. */
export const TAX_ACCOUNT_USERNAME = 'PhonixPayTax';

/** Legacy alias (kept so older imports keep compiling). */
export const TRANSACTION_TAX_RATE = PHONIXPAY_TAX_RATE;


// Global currency
// Anchored so that 1 CRS = 277.8 IQ Lira (IQ Lira = $0.00000100 USD).
export const CRS_USD = 277.8 * 0.00000100; // 0.0002778 USD
export const CRS_PKR = CRS_USD * 278; // approx PKR value

export const CRS_CURRENCY: ClubCurrency = {
  club: 'Global',
  code: 'CRS',
  name: 'CRS (Global)',
  symbol: '₡',
  gdp: 0,
  usd: CRS_USD,
};

const normalize = (club?: string | null) =>
  (club || '').toLowerCase().replace(/\s*city\s*$/, '').trim();

/** Currency for a club, or null when the club has no domestic currency yet. */
export const getClubCurrency = (club?: string | null): ClubCurrency | null => {
  const key = normalize(club);
  if (!key) return null;
  return CLUB_CURRENCIES.find((c) => normalize(c.club) === key) || null;
};

/** Currency for a club, falling back to CRS. */
export const currencyForClub = (club?: string | null): ClubCurrency =>
  getClubCurrency(club) || CRS_CURRENCY;

/** Rate: how many units of `to` you get for 1 unit of `from`. */
export const exchangeRate = (from: ClubCurrency, to: ClubCurrency): number =>
  from.usd / to.usd;

export const convertCurrency = (
  amount: number,
  from: ClubCurrency,
  to: ClubCurrency
): number => amount * exchangeRate(from, to);

export const findCurrency = (code: string): ClubCurrency =>
  [...CLUB_CURRENCIES, CRS_CURRENCY].find((c) => c.code === code) || CRS_CURRENCY;

export const ALL_CURRENCIES: ClubCurrency[] = [...CLUB_CURRENCIES, CRS_CURRENCY];

/** Nicely formatted number with commas and sensible decimals. */
export const formatCurrencyAmount = (value: number): string => {
  if (!isFinite(value)) return '0';
  const abs = Math.abs(value);
  const decimals = abs === 0 ? 0 : abs < 1 ? 6 : abs < 1000 ? 4 : 2;
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  });
};

/** e.g. "₺192,850.25 IQL" — symbol in front, code after. */
export const formatWithCurrency = (value: number, currency: ClubCurrency): string =>
  `${currency.symbol}${formatCurrencyAmount(value)} ${currency.code}`;

/** e.g. "₺192,850.25" — symbol only, no code. */
export const formatWithSymbol = (value: number, currency: ClubCurrency): string =>
  `${currency.symbol}${formatCurrencyAmount(value)}`;
