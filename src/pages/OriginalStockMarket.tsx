import { CompactAmount } from '@/components/CompactAmount';
import { stockCostCents } from '@/lib/stockValuation';
import { usePendingOperation } from '@/lib/usePendingOperation';
import { useState, useEffect, useRef } from 'react';
import {runOperation,pendingOperation} from '@/lib/freshOperations';
import { useNavigate } from 'react-router-dom';
import { TrendingUp, TrendingDown, ShoppingCart, DollarSign, BarChart3, ArrowUpRight, ArrowDownRight } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { triggerHaptic } from '@/lib/haptics';
import { formatNumberWithCommas } from '@/lib/formatNumber';
import { formatCRS } from '@/lib/freshData';
import { amountCents, centsAmount } from '@/lib/cardMoney';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface Stock {
  id: string;
  company_name: string;
  ticker: string;
  current_price: number;
  exact_price: string;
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
  avg_buy_price: string;
}

interface StockTransaction {
  id: string;
  stock_id: string;
  type: string;
  shares: number;
  price_per_share: string;
  total_amount: string;
  created_at: string;
}

const StockMarket = ({userId,onCommitted}:{userId:string;onCommitted:()=>void}) => {
  const navigate = useNavigate();
  const [pending,setPending]=usePendingOperation(userId);
  const lock=useRef(false);
  const [stocks, setStocks] = useState<Stock[]>([]);
  const [userStocks, setUserStocks] = useState<UserStock[]>([]);
  const [stockTxns, setStockTxns] = useState<StockTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const loaded = useRef(false);
  const [selectedStock, setSelectedStock] = useState<Stock | null>(null);
  const [tradeType, setTradeType] = useState<'buy' | 'sell'>('buy');
  const [shareCount, setShareCount] = useState('');
  const [tradeDialogOpen, setTradeDialogOpen] = useState(false);
  const [processing, setProcessing] = useState(false);

  useEffect(()=>{void loadData();},[userId]);
  const loadData=async()=>{
    if (!loaded.current) setLoading(true);
    try {
      const r=await (supabase as any).rpc('phonix_my_products');
      if(r.error||!r.data)throw new Error('Could not load market.');
      const source=r.data.stocks||[];
      setStocks(source.map((s:any)=>({id:s.id,company_name:s.name,ticker:s.ticker,current_price:Number(s.price_crs),exact_price:s.price_crs,logo_url:s.logo_url,description:s.description,is_active:s.active!==false,price_range_min:0,price_range_max:0,scheduled_price:null,scheduled_at:null})));
      setUserStocks(source.filter((s:any)=>s.shares>0).map((s:any)=>({id:s.id,stock_id:s.id,shares:s.shares,avg_buy_price:s.avg_price_crs||'0'})));
      setStockTxns(r.data.stock_history||[]); loaded.current = true;
    }catch(e){toast.error('Could not load market.');}finally{setLoading(false);}
  };
  async function retry(){if(lock.current)return;lock.current=true;setProcessing(true);try{await runOperation(userId,'phonix_stock_trade',{},'Pending operation',true);toast.success('Pending operation completed');await loadData();}catch(e){toast.error(e instanceof Error?e.message:'Request not confirmed');}finally{setPending(pendingOperation(userId));setProcessing(false);lock.current=false;}}
  const getUserShares = (stockId: string) => {
    return userStocks.find(us => us.stock_id === stockId)?.shares || 0;
  };

  const openTrade = (stock: Stock, type: 'buy' | 'sell') => {
    if(pending||processing||!stock.is_active)return;
    setSelectedStock(stock);
    setTradeType(type);
    setShareCount('');
    setTradeDialogOpen(true);
  };

  const executeTrade=async()=>{
    if(!selectedStock||pending||lock.current)return;
    if(!/^\d{1,3}$/.test(shareCount)||Number(shareCount)<1||Number(shareCount)>500){toast.error('Enter 1–500 whole shares');return;}
    const shares=Number(shareCount);
    lock.current=true;setProcessing(true);
    try{
      const r=await runOperation(userId,'phonix_stock_trade',{p_stock:selectedStock.id,p_side:tradeType,p_shares:shares,p_price:selectedStock.exact_price},tradeType+' '+shares+' '+selectedStock.ticker+' shares');
      toast.success((tradeType==='buy'?'Bought':'Sold')+' '+shares+' shares for '+r.amount_crs+' CRS');
      setTradeDialogOpen(false);await loadData();
    }catch(e){toast.error(e instanceof Error?e.message:'Trade not confirmed');}
    finally{setPending(pendingOperation(userId));setProcessing(false);lock.current=false;}
  };

  const totalValue = userStocks.reduce((sum, us) => {
    const stock = stocks.find(s => s.id === us.stock_id);
    return sum + (stock ? (amountCents(stock.exact_price)||0n) * BigInt(us.shares) : 0n);
  }, 0n);

  return (
    <div className="p-4 md:p-8 max-w-3xl mx-auto space-y-6">
      {pending&&<div className="glass-card rounded-xl p-3 space-y-2"><p>Pending: {pending.label}</p><HapticButton disabled={processing} onClick={retry}>Retry same request</HapticButton></div>}
      {/* Portfolio Summary */}
      <div className="relative overflow-hidden rounded-2xl p-6 bg-gradient-to-br from-emerald-600 to-teal-700 text-white glow-ring">
        <div className="absolute inset-0 bg-gradient-to-br from-white/10 to-transparent pointer-events-none" />
        <div className="relative z-10">
          <p className="text-sm opacity-80 font-medium">Portfolio Value</p>
          <p className="text-3xl md:text-4xl font-bold tracking-tight mt-1">
            <CompactAmount value={centsAmount(totalValue)} label="Portfolio value"/>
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
                        <p className="text-xs text-muted-foreground">{stock.ticker}{!stock.is_active?' · Trading paused':''}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="font-bold text-foreground">₡{formatCRS(stock.exact_price)}</p>
                      {stock.price_range_min > 0 && (
                        <p className="text-[10px] text-muted-foreground">
                          Range: ₡{formatNumberWithCommas(stock.price_range_min.toFixed(2))} – ₡{formatNumberWithCommas(stock.price_range_max.toFixed(2))}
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
                        onClick={() => openTrade(stock, 'buy')} disabled={!stock.is_active||!!pending||processing}
                      >
                        <ArrowUpRight className="w-3 h-3" /> Buy
                      </HapticButton>
                      {held > 0 && (
                        <HapticButton
                          variant="outline"
                          size="sm"
                          className="h-8 px-4 rounded-lg text-xs font-semibold gap-1"
                          onClick={() => openTrade(stock, 'sell')} disabled={!stock.is_active||!!pending||processing}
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
              const currentValue = (amountCents(stock.exact_price)||0n) * BigInt(us.shares);
              const costBasis = stockCostCents(us.avg_buy_price, us.shares);
              const pnl = costBasis === null ? null : currentValue - costBasis;
              const pnlPercent = pnl !== null && costBasis !== null && costBasis > 0n ? centsAmount((pnl * 10000n) / costBasis) : null;

              return (
                <div key={us.id} className="glass-card rounded-2xl p-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-xl bg-primary/10 flex items-center justify-center text-primary font-bold text-sm">
                        {stock.ticker.slice(0, 3)}
                      </div>
                      <div>
                        <p className="font-semibold text-foreground text-sm">{stock.company_name}</p>
                        <p className="text-xs text-muted-foreground">{us.shares} shares · avg ₡{formatCRS(us.avg_buy_price)}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="font-bold text-foreground"><CompactAmount value={centsAmount(currentValue)} label="Holding value"/></p>
                      <p className={`text-xs font-medium flex items-center justify-end gap-0.5 ${pnl === null ? 'text-muted-foreground' : pnl >= 0n ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
                        {pnlPercent !== null && (pnl! >= 0n ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />)}
                        {pnlPercent === null ? 'Return unavailable' : `${pnl! >= 0n ? '+' : ''}${pnlPercent}%`}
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
                      @ ₡{formatCRS(txn.price_per_share)} · {new Date(txn.created_at).toLocaleDateString()}
                    </p>
                  </div>
                  <p className={`font-semibold text-sm ${txn.type === 'buy' ? 'text-red-500' : 'text-green-600 dark:text-green-400'}`}>
                    {txn.type === 'buy' ? '-' : '+'}<CompactAmount value={txn.total_amount} label="Trade amount"/>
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
                <p className="text-2xl font-bold text-foreground">₡{formatCRS(selectedStock.exact_price)}</p>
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
                    ₡{formatCRS(centsAmount(BigInt(parseInt(shareCount))*(amountCents(selectedStock.exact_price)||0n)))}
                  </p>
                </div>
              )}

              <HapticButton
                className={`w-full h-12 rounded-xl font-semibold ${tradeType === 'sell' ? 'bg-red-500 hover:bg-red-600 text-white' : ''}`}
                onClick={executeTrade}
                disabled={processing||!!pending||!/^\d{1,3}$/.test(shareCount)||Number(shareCount)<1||Number(shareCount)>500}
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
