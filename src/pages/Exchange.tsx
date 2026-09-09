import { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, TrendingUp, Globe } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { HapticButton } from '@/components/HapticButton';
import {
  ALL_CURRENCIES,
  CLUB_CURRENCIES,
  CRS_CURRENCY,
  CRS_PKR,
  CRS_USD,
  convertCurrency,
  currencyForClub,
  exchangeRate,
  findCurrency,
  formatCurrencyAmount,
} from '@/lib/currency';

const Exchange = () => {
  const [fromCode, setFromCode] = useState('IQL');
  const [toCode, setToCode] = useState('HUZ');
  const [amount, setAmount] = useState('1');

  useEffect(() => {
    const stored = localStorage.getItem('phoenixpay_user');
    if (stored) {
      try {
        const club = JSON.parse(stored).clubName;
        const cur = currencyForClub(club);
        if (cur.code !== 'CRS') setFromCode(cur.code);
      } catch {}
    }
  }, []);

  const from = findCurrency(fromCode);
  const to = findCurrency(toCode);
  const rate = exchangeRate(from, to);
  const numeric = parseFloat(amount.replace(/,/g, '')) || 0;
  const converted = useMemo(() => convertCurrency(numeric, from, to), [numeric, from, to]);

  const swap = () => {
    setFromCode(toCode);
    setToCode(fromCode);
  };

  return (
    <div className="p-4 md:p-8 max-w-3xl mx-auto space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl md:text-3xl font-display font-bold text-foreground">Currency Exchange</h1>
        <p className="text-sm text-muted-foreground">
          Every club has its own currency. CRS stays the global currency for stocks, checkouts and platform payments.
        </p>
      </header>

      {/* Calculator */}
      <section className="glass-card rounded-2xl p-5 space-y-4 animate-fade-in-up">
        <div className="space-y-2">
          <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Amount</label>
          <div className="flex gap-2">
            <Input
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="h-12 text-lg tabular-nums rounded-xl"
              placeholder="0"
            />
            <Select value={fromCode} onValueChange={setFromCode}>
              <SelectTrigger className="h-12 w-[150px] rounded-xl"><SelectValue /></SelectTrigger>
              <SelectContent>
                {ALL_CURRENCIES.map((c) => (
                  <SelectItem key={c.code} value={c.code}>{c.code} · {c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="flex justify-center">
          <HapticButton variant="ghost" size="icon" onClick={swap} className="rounded-full h-10 w-10 bg-primary/10" title="Swap">
            <ArrowLeftRight className="w-4 h-4 text-primary" />
          </HapticButton>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Converts to</label>
          <div className="flex gap-2">
            <div className="flex-1 h-12 rounded-xl bg-muted/50 border border-border/40 flex items-center px-4 text-lg font-semibold tabular-nums text-foreground overflow-hidden">
              {to.symbol}{formatCurrencyAmount(converted)}
            </div>
            <Select value={toCode} onValueChange={setToCode}>
              <SelectTrigger className="h-12 w-[150px] rounded-xl"><SelectValue /></SelectTrigger>
              <SelectContent>
                {ALL_CURRENCIES.map((c) => (
                  <SelectItem key={c.code} value={c.code}>{c.code} · {c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="rounded-xl bg-primary/10 border border-primary/20 p-4 text-sm space-y-1">
          <p className="font-semibold text-foreground">
            1 {from.code} = {formatCurrencyAmount(rate)} {to.code}
          </p>
          <p className="text-muted-foreground">
            1 {to.code} = {formatCurrencyAmount(1 / rate)} {from.code}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {[from, to].map((c, i) => (
            <div key={i} className="rounded-xl border border-border/40 p-3 space-y-1">
              <p className="text-xs text-muted-foreground">{i === 0 ? 'Source' : 'Target'}</p>
              <p className="font-semibold text-foreground text-sm">{c.name}</p>
              <p className="text-xs text-muted-foreground">{c.club}</p>
              <p className="text-xs text-muted-foreground">
                {c.gdp ? `GDP $${c.gdp.toLocaleString()}` : 'Global currency'}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Rates table */}
      <section className="glass-card rounded-2xl p-5 space-y-3 animate-fade-in-up">
        <div className="flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-primary" />
          <h2 className="font-bold text-foreground">Club currencies &amp; GDP</h2>
        </div>
        <div className="space-y-2">
          {CLUB_CURRENCIES.map((c, i) => (
            <div
              key={c.code}
              className="flex items-center justify-between gap-3 p-3 rounded-xl bg-muted/40 animate-fade-in-up"
              style={{ animationDelay: `${i * 0.05}s` }}
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground truncate">{c.symbol} {c.name} <span className="text-muted-foreground font-normal">({c.code})</span></p>
                <p className="text-xs text-muted-foreground">{c.club} · GDP ${c.gdp.toLocaleString()}</p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-xs text-muted-foreground">1 {c.code}</p>
                <p className="text-sm font-semibold tabular-nums text-foreground">${c.usd.toFixed(8)}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* CRS */}
      <section className="glass-card rounded-2xl p-5 space-y-2 animate-fade-in-up">
        <div className="flex items-center gap-2">
          <Globe className="w-4 h-4 text-primary" />
          <h2 className="font-bold text-foreground">CRS — global currency</h2>
        </div>
        <p className="text-sm text-muted-foreground">
          CRS is still used for stocks, checkouts and platform purchases.
        </p>
        <p className="text-sm tabular-nums text-foreground">1 {CRS_CURRENCY.code} = ${CRS_USD.toFixed(7)} USD</p>
        <p className="text-sm tabular-nums text-foreground">1 {CRS_CURRENCY.code} = ₨{CRS_PKR.toFixed(4)} PKR</p>
        <p className="text-sm tabular-nums text-foreground">1 {CRS_CURRENCY.code} = 277.8 IQL</p>
      </section>
    </div>
  );
};

export default Exchange;
