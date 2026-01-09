import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, Search } from 'lucide-react';
import ThemeToggle from '@/components/ThemeToggle';
import { HapticButton } from '@/components/HapticButton';

interface Transaction {
  id: number;
  transactionId?: string;
  type: 'sent' | 'received';
  recipient: string;
  amount: number;
  date: string;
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
    setTransactions(user.transactions || []);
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
            <ThemeToggle />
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
            {transactions.map((tx) => (
              <div 
                key={tx.id}
                className="flex items-center gap-4 p-4 glass-card rounded-xl cursor-pointer hover:border-primary/50 transition-colors"
                onClick={() => tx.transactionId && navigate(`/transaction-lookup?id=${tx.transactionId}`)}
              >
                <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
                  <ArrowUpRight className="w-6 h-6 text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-foreground truncate">
                    Sent to {tx.recipient}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {new Date(tx.date).toLocaleDateString()} · {new Date(tx.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </p>
                  {tx.transactionId && (
                    <p className="text-xs text-muted-foreground font-mono">{tx.transactionId}</p>
                  )}
                </div>
                <p className="font-bold text-foreground">
                  -${tx.amount.toLocaleString()}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default Transactions;
