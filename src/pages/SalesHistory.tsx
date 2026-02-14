import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, DollarSign, ShoppingBag, Bell } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { supabase } from '@/integrations/supabase/client';
import { formatNumberWithCommas } from '@/lib/formatNumber';

interface SaleNotification {
  id: string;
  product_name: string;
  amount: number;
  created_at: string;
}

const SalesHistory = () => {
  const navigate = useNavigate();
  const [sales, setSales] = useState<SaleNotification[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const isLoggedIn = localStorage.getItem('phoenixpay_logged_in');
    const storedUser = localStorage.getItem('phoenixpay_user');
    if (isLoggedIn !== 'true' || !storedUser) {
      navigate('/');
      return;
    }
    const user = JSON.parse(storedUser);
    if (user.profileId) {
      loadSales(user.profileId);
    }
  }, [navigate]);

  const loadSales = async (profileId: string) => {
    const { data, error } = await supabase
      .from('sale_notifications')
      .select('*')
      .eq('profile_id', profileId)
      .order('created_at', { ascending: false });

    if (!error && data) {
      setSales(data as SaleNotification[]);
    }
    setLoading(false);
  };

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  const formatTime = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="min-h-screen bg-background p-4 md:p-6">
      <div className="max-w-md mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-center gap-4 animate-fade-in">
          <HapticButton variant="ghost" size="icon" onClick={() => navigate('/home')} className="rounded-full">
            <ArrowLeft className="w-5 h-5" />
          </HapticButton>
          <div>
            <h1 className="text-xl font-bold text-foreground">Sales History</h1>
            <p className="text-sm text-muted-foreground">{sales.length} notification{sales.length !== 1 ? 's' : ''}</p>
          </div>
        </div>

        {/* Sales List */}
        {loading ? (
          <div className="space-y-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="glass-card rounded-2xl p-4 animate-pulse">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-full bg-muted" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 bg-muted rounded w-3/4" />
                    <div className="h-3 bg-muted rounded w-1/2" />
                  </div>
                  <div className="h-5 bg-muted rounded w-16" />
                </div>
              </div>
            ))}
          </div>
        ) : sales.length === 0 ? (
          <div className="text-center py-16 animate-fade-in-up">
            <div className="w-20 h-20 mx-auto rounded-full bg-muted flex items-center justify-center mb-4">
              <Bell className="w-10 h-10 text-muted-foreground" />
            </div>
            <p className="font-semibold text-foreground">No Sales Yet</p>
            <p className="text-sm text-muted-foreground mt-1">
              When someone purchases from your checkout pages, you'll see it here.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {sales.map((sale, index) => (
              <div
                key={sale.id}
                className="glass-card rounded-2xl p-4 animate-fade-in-up"
                style={{ animationDelay: `${index * 0.05}s` }}
              >
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-full bg-green-500/10 flex items-center justify-center shrink-0">
                    <DollarSign className="w-6 h-6 text-green-500" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-foreground text-sm truncate">
                      You made a sale of {sale.product_name}!
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatDate(sale.created_at)} • {formatTime(sale.created_at)}
                    </p>
                  </div>
                  <p className="font-bold text-green-500 text-sm shrink-0">
                    +${formatNumberWithCommas(sale.amount.toString())}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default SalesHistory;
