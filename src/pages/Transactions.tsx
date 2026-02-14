import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, ArrowDownLeft, Search } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { supabase } from '@/integrations/supabase/client';

interface Transaction {
  id: string;
  transaction_id: string;
  type: string;
  recipient_username: string | null;
  sender_username: string | null;
  amount: number;
  created_at: string;
}

const Transactions = () => {
  const navigate = useNavigate();
  const [transactions, setTransactions] = useState<Transaction[]>([]);

  useEffect(() => {
    const storedUser = localStorage.getItem('phoenixpay_user');
    if (!storedUser) {
      navigate('/');
      return;
    }
    const user = JSON.parse(storedUser);

    const fetchTransactions = async () => {
      const { data: profile } = await supabase
        .from('profiles')
        .select('id')
        .ilike('username', user.username)
        .maybeSingle();

      if (profile) {
        const { data } = await supabase
          .from('transactions')
          .select('*')
          .eq('profile_id', profile.id)
          .order('created_at', { ascending: false });

        if (data) setTransactions(data);
      }
    };

    fetchTransactions();
  }, [navigate]);

  return (
    <div className="min-h-screen bg-background p-4 md:p-6">
      <div className="max-w-md mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <HapticButton variant="ghost" size="icon" onClick={() => navigate('/home')} className="rounded-full">
              <ArrowLeft className="w-5 h-5" />
            </HapticButton>
            <h1 className="text-xl font-bold text-foreground">Transactions</h1>
          </div>
          <div className="flex items-center gap-1">
            <HapticButton variant="ghost" size="icon" onClick={() => navigate('/transaction-lookup')} className="rounded-full">
              <Search className="w-5 h-5" />
            </HapticButton>
          </div>
        </div>

        {transactions.length === 0 ? (
          <div className="text-center py-16">
            <div className="w-16 h-16 mx-auto rounded-full bg-muted flex items-center justify-center mb-4">
              <ArrowUpRight className="w-8 h-8 text-muted-foreground" />
            </div>
            <p className="text-muted-foreground font-medium">No transactions yet</p>
            <p className="text-sm text-muted-foreground mt-1">Your transfers will appear here</p>
          </div>
        ) : (
          <div className="space-y-3">
            {transactions.map((tx) => {
              const isSent = tx.type === 'sent';
              const label = isSent ? `Sent to ${tx.recipient_username}` : `Received from ${tx.sender_username}`;
              return (
                <div 
                  key={tx.id}
                  className="flex items-center gap-4 p-4 glass-card rounded-xl cursor-pointer hover:border-primary/50 transition-colors"
                  onClick={() => tx.transaction_id && navigate(`/transaction-lookup?id=${tx.transaction_id}`)}
                >
                  <div className={`w-12 h-12 rounded-full flex items-center justify-center ${isSent ? 'bg-primary/10' : 'bg-green-500/10'}`}>
                    {isSent ? <ArrowUpRight className="w-6 h-6 text-primary" /> : <ArrowDownLeft className="w-6 h-6 text-green-500" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-foreground truncate">{label}</p>
                    <p className="text-sm text-muted-foreground">
                      {new Date(tx.created_at).toLocaleDateString()} · {new Date(tx.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </p>
                    <p className="text-xs text-muted-foreground font-mono">{tx.transaction_id}</p>
                  </div>
                  <p className={`font-bold ${isSent ? 'text-foreground' : 'text-green-500'}`}>
                    {isSent ? '-' : '+'}${tx.amount.toLocaleString()}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default Transactions;
