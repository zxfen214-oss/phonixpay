import { PayoutReason } from '@/components/PayoutReason';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Search, Receipt } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { triggerHaptic } from '@/lib/haptics';
import { supabase } from '@/integrations/supabase/client';
import { activityTitle, activityType, activityPayoutReason, formatCRS } from '@/lib/freshData';

interface Transaction {
  id: string;
  transactionId: string;
  type: 'sent' | 'received' | 'sale';
  recipient: string;
  amount: string;
  date: string;
  reason?: string;
}

const TransactionLookup = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialId = searchParams.get('id') || '';

  const [searchId, setSearchId] = useState(initialId);
  const [transaction, setTransaction] = useState<Transaction | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const handleSearch = async () => {
    if (!searchId.trim()) return;

    triggerHaptic('light');
    setHasSearched(true);

    if(busy)return;setBusy(true);setError('');setTransaction(null);
    try{const {data,error}=await (supabase as any).rpc('phonix_transaction_lookup',{p_id:searchId.trim()});if(error)throw error;const found=data?.items?.[0];
      if(found){setTransaction({id:found.id,transactionId:found.public_reference||found.request_id||found.id,type:activityType(found),recipient:found.kind==='admin_payout'?'PhonixPay Payout':found.counterparty||activityTitle(found),reason:activityPayoutReason(found),amount:found.delta_crs.replace(/^-/,'') ,date:found.created_at});setNotFound(false);triggerHaptic('success');}
      else{setNotFound(true);triggerHaptic('error');}
    }catch(e:any){setError(e.message||'Could not look up the transaction.');setNotFound(false);}finally{setBusy(false);}

  };

  return (
    <div className="min-h-screen bg-background p-4 md:p-6">
      <div className="max-w-md mx-auto space-y-6">
        <div className="flex items-center animate-fade-in">
          <div className="flex items-center gap-4">
            <HapticButton variant="ghost" size="icon" onClick={() => navigate('/transactions')} className="rounded-full">
              <ArrowLeft className="w-5 h-5" />
            </HapticButton>
            <h1 className="text-xl font-bold text-foreground">Find Transaction</h1>
          </div>
        </div>

        {/* Search Box */}
        <div className="space-y-4 animate-fade-in-up" style={{ animationDelay: '0.1s' }}>
          <div className="relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
            <Input
              value={searchId}
              onChange={(e) => setSearchId(e.target.value)}
              placeholder="Enter transaction or receipt ID"
              className="pl-12 h-14 rounded-xl glass-card"
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
            />
          </div>
          <HapticButton
            className="w-full h-12 rounded-xl gradient-primary"
            onClick={handleSearch} disabled={busy||!searchId.trim()}
          >
            {busy?'Searching…':'Search'}
          </HapticButton>
        </div>

        {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
        {/* Result */}
        {hasSearched && (
          <div className="animate-fade-in-up" style={{ animationDelay: '0.2s' }}>
            {transaction ? (
              <div className="glass-card rounded-2xl p-6 space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-full bg-success/10 flex items-center justify-center">
                    <Receipt className="w-6 h-6 text-success" />
                  </div>
                  <div>
                    <p className="font-semibold text-foreground">Transaction Found</p>
                    <p className="text-xs text-muted-foreground font-mono break-all">{transaction.transactionId}</p>
                  </div>
                </div>

                <div className="border-t border-border pt-4 space-y-3">
                  <PayoutReason reason={transaction.reason} />
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Type</span>
                    <span className="font-semibold text-foreground capitalize">{transaction.type}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">
                      {transaction.type === 'sent' ? 'To' : 'From'}
                    </span>
                    <span className="font-semibold text-foreground">{transaction.recipient}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Amount</span>
                    <span className="font-semibold text-foreground">
                      {transaction.type === 'sent' ? '-' : '+'}{formatCRS(transaction.amount)} CRS
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Date</span>
                    <span className="font-semibold text-foreground">
                      {new Date(transaction.date).toLocaleDateString()}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Time</span>
                    <span className="font-semibold text-foreground">
                      {new Date(transaction.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                </div>
              </div>
            ) : notFound ? (
              <div className="text-center py-12 glass-card rounded-2xl">
                <div className="w-16 h-16 mx-auto rounded-full bg-muted flex items-center justify-center mb-4">
                  <Search className="w-8 h-8 text-muted-foreground" />
                </div>
                <p className="font-semibold text-foreground">Transaction Not Found</p>
                <p className="text-sm text-muted-foreground mt-1">Check the ID and try again</p>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
};

export default TransactionLookup;
