import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { TrendingUp, TrendingDown, ShoppingCart, DollarSign, BarChart3, ArrowUpRight, ArrowDownRight } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { triggerHaptic } from '@/lib/haptics';
import { formatNumberWithCommas } from '@/lib/formatNumber';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface Stock {
  id: string;
  company_name: string;
  ticker: string;
  current_price: number;
  logo_url: string | null;
  description: string | null;
  is_active: boolean;
  price_range_min: number;
  price_range_max: number;
  scheduled_price: number | null;
  scheduled_at: string | null;
}

interface UserStock {
  id: string;
  stock_id: string;
  shares: number;
  avg_buy_price: number;
}

interface StockTransaction {
  id: string;
  stock_id: string;
  type: string;
  shares: number;
  price_per_share: number;
  total_amount: number;
  created_at: string;
}

const StockMarket = () => {
  const navigate = useNavigate();
  const [user, setUser] = useState<any>(null);
  const [stocks, setStocks] = useState<Stock[]>([]);
  const [userStocks, setUserStocks] = useState<UserStock[]>([]);
  const [stockTxns, setStockTxns] = useState<StockTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedStock, setSelectedStock] = useState<Stock | null>(null);
  const [tradeType, setTradeType] = useState<'buy' | 'sell'>('buy');
  const [shareCount, setShareCount] = useState('');
  const [tradeDialogOpen, setTradeDialogOpen] = useState(false);
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    const storedUser = localStorage.getItem('phoenixpay_user');
    if (!storedUser) { navigate('/'); return; }
    const userData = JSON.parse(storedUser);
    setUser(userData);
    loadData(userData.profileId);
  }, [navigate]);

  const loadData = async (profileId: string) => {
    setLoading(true);
    const [stocksRes, holdingsRes, txnRes] = await Promise.all([
      supabase.from('stocks').select('*').eq('is_active', true).order('company_name'),
      supabase.from('user_stocks').select('*').eq('profile_id', profileId),
      supabase.from('stock_transactions').select('*').eq('profile_id', profileId).order('created_at', { ascending: false }).limit(50),
    ]);
    if (stocksRes.data) setStocks(stocksRes.data as Stock[]);
    if (holdingsRes.data) setUserStocks(holdingsRes.data as UserStock[]);
    if (txnRes.data) setStockTxns(txnRes.data as StockTransaction[]);
    setLoading(false);
  };

  const getUserShares = (stockId: string) => {
    return userStocks.find(us => us.stock_id === stockId)?.shares || 0;
  };

  const openTrade = (stock: Stock, type: 'buy' | 'sell') => {
    setSelectedStock(stock);
    setTradeType(type);
    setShareCount('');
    setTradeDialogOpen(true);
  };

  const executeTrade = async () => {
    if (!selectedStock || !user) return;
    const shares = parseInt(shareCount);
    if (isNaN(shares) || shares <= 0) { toast.error('Enter a valid number of shares'); return; }

    if (tradeType === 'buy' && shares > 500) {
      toast.error('Maximum 500 shares per purchase');
      return;
    }

    const currentHolding = getUserShares(selectedStock.id);

    if (tradeType === 'buy') {
      const totalExisting = currentHolding + shares;
      if (totalExisting > 500) {
        toast.error(`You can hold max 500 shares. You already have ${currentHolding}.`);
        return;
      }
    }

    if (tradeType === 'sell' && shares > currentHolding) {
      toast.error(`You only have ${currentHolding} shares to sell`);
      return;
    }

    setProcessing(true);
    const totalAmount = shares * selectedStock.current_price;

    try {
      // Record the stock transaction
      const { error: txnError } = await supabase.from('stock_transactions').insert({
        profile_id: user.profileId,
        stock_id: selectedStock.id,
        type: tradeType,
        shares,
        price_per_share: selectedStock.current_price,
        total_amount: totalAmount,
      });
      if (txnError) throw txnError;

      // Update user_stocks holdings
      if (tradeType === 'buy') {
        const existing = userStocks.find(us => us.stock_id === selectedStock.id);
        if (existing) {
          const newShares = existing.shares + shares;
          const newAvg = ((existing.avg_buy_price * existing.shares) + (selectedStock.current_price * shares)) / newShares;
          await supabase.from('user_stocks').update({ shares: newShares, avg_buy_price: newAvg }).eq('id', existing.id);
        } else {
          await supabase.from('user_stocks').insert({
            profile_id: user.profileId,
            stock_id: selectedStock.id,
            shares,
            avg_buy_price: selectedStock.current_price,
          });
        }
      } else {
        const existing = userStocks.find(us => us.stock_id === selectedStock.id);
        if (existing) {
          const newShares = existing.shares - shares;
          if (newShares <= 0) {
            await supabase.from('user_stocks').delete().eq('id', existing.id);
          } else {
            await supabase.from('user_stocks').update({ shares: newShares }).eq('id', existing.id);
          }
        }
      }

      // Send Discord webhook
      await supabase.functions.invoke('stock-discord-webhook', {
        body: {
          type: tradeType,
          username: user.username,
          shares,
          companyName: selectedStock.company_name,
          price: totalAmount,
        },
      });

      triggerHaptic('success');
      toast.success(`${tradeType === 'buy' ? 'Bought' : 'Sold'} ${shares} shares of ${selectedStock.ticker} for $${formatNumberWithCommas(totalAmount.toString())}`);
      setTradeDialogOpen(false);
      loadData(user.profileId);
    } catch (err: any) {
      toast.error(err.message || 'Trade failed');
    } finally {
      setProcessing(false);
    }
  };

  if (!user) return null;

  const totalValue = userStocks.reduce((sum, us) => {
    const stock = stocks.find(s => s.id === us.stock_id);
    return sum + (stock ? stock.current_price * us.shares : 0);
  }, 0);

  return (
    <div className="p-4 md:p-8 max-w-3xl mx-auto space-y-6">
      {/* Portfolio Summary */}
      <div className="relative overflow-hidden rounded-2xl p-6 bg-gradient-to-br from-emerald-600 to-teal-700 text-white glow-ring">
        <div className="absolute inset-0 bg-gradient-to-br from-white/10 to-transparent pointer-events-none" />
        <div className="relative z-10">
          <p className="text-sm opacity-80 font-medium">Portfolio Value</p>
          <p className="text-3xl md:text-4xl font-bold tracking-tight mt-1">
            ${formatNumberWithCommas(totalValue.toFixed(2))}
          </p>
          <p className="text-xs opacity-60 mt-2">
            {userStocks.length} stock{userStocks.length !== 1 ? 's' : ''} held
          </p>
        </div>
      </div>

      <Tabs defaultValue="market" className="space-y-4">
        <TabsList className="w-full">
          <TabsTrigger value="market" className="flex-1">Market</TabsTrigger>
          <TabsTrigger value="portfolio" className="flex-1">Portfolio</TabsTrigger>
          <TabsTrigger value="history" className="flex-1">History</TabsTrigger>
        </TabsList>

        {/* Market Tab */}
        <TabsContent value="market" className="space-y-3">
          {loading ? (
            <div className="text-center py-12 text-muted-foreground">Loading stocks...</div>
          ) : stocks.length === 0 ? (
            <div className="text-center py-12 glass-card rounded-xl">
              <BarChart3 className="w-10 h-10 mx-auto mb-3 text-muted-foreground opacity-50" />
              <p className="font-medium text-foreground">No stocks available</p>
              <p className="text-sm text-muted-foreground mt-1">Stocks will appear here once listed</p>
            </div>
          ) : (
            stocks.map((stock) => {
              const held = getUserShares(stock.id);
              return (
                <div key={stock.id} className="glass-card rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-xl bg-primary/10 flex items-center justify-center text-primary font-bold text-sm">
                        {stock.ticker.slice(0, 3)}
                      </div>
                      <div>
                        <p className="font-semibold text-foreground text-sm">{stock.company_name}</p>
                        <p className="text-xs text-muted-foreground">{stock.ticker}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="font-bold text-foreground">${formatNumberWithCommas(stock.current_price.toFixed(2))}</p>
                      {stock.price_range_min > 0 && (
                        <p className="text-[10px] text-muted-foreground">
                          Range: ${formatNumberWithCommas(stock.price_range_min.toFixed(2))} – ${formatNumberWithCommas(stock.price_range_max.toFixed(2))}
                        </p>
                      )}
                    </div>
                  </div>

                  {stock.description && (
                    <p className="text-xs text-muted-foreground">{stock.description}</p>
                  )}

                  <div className="flex items-center justify-between pt-1">
                    <div className="text-xs text-muted-foreground">
                      {held > 0 ? (
                        <span className="text-primary font-medium">You hold {held} share{held !== 1 ? 's' : ''}</span>
                      ) : (
                        <span>No shares held</span>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <HapticButton
                        size="sm"
                        className="h-8 px-4 rounded-lg text-xs font-semibold gap-1"
                        onClick={() => openTrade(stock, 'buy')}
                      >
                        <ArrowUpRight className="w-3 h-3" /> Buy
                      </HapticButton>
                      {held > 0 && (
                        <HapticButton
                          variant="outline"
                          size="sm"
                          className="h-8 px-4 rounded-lg text-xs font-semibold gap-1"
                          onClick={() => openTrade(stock, 'sell')}
                        >
                          <ArrowDownRight className="w-3 h-3" /> Sell
                        </HapticButton>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </TabsContent>

        {/* Portfolio Tab */}
        <TabsContent value="portfolio" className="space-y-3">
          {userStocks.length === 0 ? (
            <div className="text-center py-12 glass-card rounded-xl">
              <ShoppingCart className="w-10 h-10 mx-auto mb-3 text-muted-foreground opacity-50" />
              <p className="font-medium text-foreground">No stocks in portfolio</p>
              <p className="text-sm text-muted-foreground mt-1">Buy stocks from the market tab</p>
            </div>
          ) : (
            userStocks.map((us) => {
              const stock = stocks.find(s => s.id === us.stock_id);
              if (!stock) return null;
              const currentValue = stock.current_price * us.shares;
              const costBasis = us.avg_buy_price * us.shares;
              const pnl = currentValue - costBasis;
              const pnlPercent = costBasis > 0 ? (pnl / costBasis) * 100 : 0;

              return (
                <div key={us.id} className="glass-card rounded-2xl p-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-xl bg-primary/10 flex items-center justify-center text-primary font-bold text-sm">
                        {stock.ticker.slice(0, 3)}
                      </div>
                      <div>
                        <p className="font-semibold text-foreground text-sm">{stock.company_name}</p>
                        <p className="text-xs text-muted-foreground">{us.shares} shares · avg ${formatNumberWithCommas(us.avg_buy_price.toFixed(2))}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="font-bold text-foreground">${formatNumberWithCommas(currentValue.toFixed(2))}</p>
                      <p className={`text-xs font-medium flex items-center justify-end gap-0.5 ${pnl >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
                        {pnl >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                        {pnl >= 0 ? '+' : ''}{pnlPercent.toFixed(2)}%
                      </p>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </TabsContent>

        {/* History Tab */}
        <TabsContent value="history" className="space-y-2">
          {stockTxns.length === 0 ? (
            <div className="text-center py-12 glass-card rounded-xl">
              <p className="text-muted-foreground">No stock transactions yet</p>
            </div>
          ) : (
            stockTxns.map((txn) => {
              const stock = stocks.find(s => s.id === txn.stock_id);
              return (
                <div key={txn.id} className="flex items-center gap-3 p-3 glass-card rounded-xl">
                  <div className={`w-9 h-9 rounded-full flex items-center justify-center ${txn.type === 'buy' ? 'bg-green-500/10' : 'bg-red-500/10'}`}>
                    {txn.type === 'buy' ? <ArrowUpRight className="w-4 h-4 text-green-600" /> : <ArrowDownRight className="w-4 h-4 text-red-500" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">
                      {txn.type === 'buy' ? 'Bought' : 'Sold'} {txn.shares} {stock?.ticker || ''}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      @ ${formatNumberWithCommas(txn.price_per_share.toFixed(2))} · {new Date(txn.created_at).toLocaleDateString()}
                    </p>
                  </div>
                  <p className={`font-semibold text-sm ${txn.type === 'buy' ? 'text-red-500' : 'text-green-600 dark:text-green-400'}`}>
                    {txn.type === 'buy' ? '-' : '+'}${formatNumberWithCommas(txn.total_amount.toFixed(2))}
                  </p>
                </div>
              );
            })
          )}
        </TabsContent>
      </Tabs>

      {/* Trade Dialog */}
      <Dialog open={tradeDialogOpen} onOpenChange={setTradeDialogOpen}>
        <DialogContent className="rounded-2xl max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-lg">
              {tradeType === 'buy' ? 'Buy' : 'Sell'} {selectedStock?.ticker}
            </DialogTitle>
          </DialogHeader>
          {selectedStock && (
            <div className="space-y-4">
              <div className="glass-card rounded-xl p-3 text-center">
                <p className="text-xs text-muted-foreground">{selectedStock.company_name}</p>
                <p className="text-2xl font-bold text-foreground">${formatNumberWithCommas(selectedStock.current_price.toFixed(2))}</p>
                <p className="text-xs text-muted-foreground">per share</p>
              </div>

              {tradeType === 'sell' && (
                <p className="text-xs text-center text-muted-foreground">
                  You have {getUserShares(selectedStock.id)} shares available
                </p>
              )}

              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">Number of Shares (max 500)</label>
                <Input
                  type="number"
                  placeholder="Enter shares"
                  value={shareCount}
                  onChange={(e) => setShareCount(e.target.value)}
                  min={1}
                  max={tradeType === 'buy' ? 500 - getUserShares(selectedStock.id) : getUserShares(selectedStock.id)}
                  className="h-12 rounded-xl text-center text-lg font-semibold"
                />
              </div>

              {shareCount && parseInt(shareCount) > 0 && (
                <div className="glass-card rounded-xl p-3 text-center">
                  <p className="text-xs text-muted-foreground">Total {tradeType === 'buy' ? 'Cost' : 'Revenue'}</p>
                  <p className="text-xl font-bold text-foreground">
                    ${formatNumberWithCommas((parseInt(shareCount) * selectedStock.current_price).toFixed(2))}
                  </p>
                </div>
              )}

              <HapticButton
                className={`w-full h-12 rounded-xl font-semibold ${tradeType === 'sell' ? 'bg-red-500 hover:bg-red-600 text-white' : ''}`}
                onClick={executeTrade}
                disabled={processing}
              >
                {processing ? 'Processing...' : `${tradeType === 'buy' ? 'Buy' : 'Sell'} Shares`}
              </HapticButton>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default StockMarket;
