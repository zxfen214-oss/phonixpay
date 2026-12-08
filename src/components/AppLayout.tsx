import { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Home,
  ArrowUpRight,
  ArrowDownLeft,
  Receipt,
  CreditCard,
  History,
  ShoppingBag,
  Settings,
  ShieldCheck,
  Menu,
  X,
  LogOut,
  BarChart3,
  Code,
  Users,
  ArrowLeftRight,
  HandCoins,
  Coins,
} from 'lucide-react';
import PhonixLogo from '@/components/PhonixLogo';
import { HapticButton } from '@/components/HapticButton';
import { supabase } from '@/integrations/supabase/client';
import { useAccountType } from '@/lib/accounts';

interface AppLayoutProps {
  children: React.ReactNode;
}

const NAV_ITEMS: { label: string; icon: any; route: string; businessOnly?: boolean; crsManagerOnly?: boolean }[] = [
  { label: 'Home', icon: Home, route: '/home' },
  { label: 'Send', icon: ArrowUpRight, route: '/transfer' },
  { label: 'Receive', icon: ArrowDownLeft, route: '/receive' },
  { label: 'Bills', icon: Receipt, route: '/bills' },
  { label: 'Cards', icon: CreditCard, route: '/virtual-cards' },
  { label: 'Loans', icon: HandCoins, route: '/loans' },
  { label: 'History', icon: History, route: '/transactions' },
  { label: 'Business', icon: Users, route: '/business', businessOnly: true },
  { label: 'Sales', icon: ShoppingBag, route: '/sales-history', businessOnly: true },
  { label: 'Stocks', icon: BarChart3, route: '/stocks' },
  { label: 'Exchange', icon: ArrowLeftRight, route: '/exchange' },
  { label: 'API', icon: Code, route: '/api-docs', businessOnly: true },
  { label: 'CRS Treasury', icon: Coins, route: '/crs-management', crsManagerOnly: true },
  { label: 'Settings', icon: Settings, route: '/settings' },
];

const AppLayout = ({ children }: AppLayoutProps) => {
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isCrsManager, setIsCrsManager] = useState(false);
  const { isBusiness } = useAccountType();
  const navItems = NAV_ITEMS.filter((item) => (!item.businessOnly || isBusiness) && (!item.crsManagerOnly || isCrsManager));

  useEffect(() => {
    const storedUser = localStorage.getItem('phoenixpay_user');
    if (storedUser) {
      const userData = JSON.parse(storedUser);
      if (userData.profileId) {
        supabase.rpc('crs_currency_manager_access', { p_profile_id: userData.profileId }).then(({ data, error }) => {
          if (!error) setIsCrsManager(Boolean(data));
        });
        supabase
          .from('user_roles')
          .select('role')
          .eq('user_id', userData.profileId)
          .eq('role', 'admin')
          .maybeSingle()
          .then(({ data }) => {
            if (data) setIsAdmin(true);
          });
      }
    }
  }, []);

  const handleLogout = () => {
    localStorage.removeItem('phoenixpay_logged_in');
    navigate('/');
  };

  return (
    <div className="min-h-screen flex w-full bg-transparent">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-foreground/20 backdrop-blur-sm z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-[100dvh] w-[260px] glass-card-strong border-r border-border/30 flex flex-col transition-transform duration-300 ease-out lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Logo */}
        <div className="relative px-4 pt-5 pb-3 flex items-center justify-center">
          <PhonixLogo size="xl" className="!w-24 !h-24" />

          <HapticButton
            variant="ghost"
            size="icon"
            className="lg:hidden rounded-full h-8 w-8 absolute right-3 top-3"
            onClick={() => setSidebarOpen(false)}
          >
            <X className="w-4 h-4" />
          </HapticButton>
        </div>


        {/* Navigation */}
        <nav className="flex-1 px-3 pt-2 pb-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const isActive = location.pathname === item.route;
            return (
              <button
                key={item.route}
                onClick={() => {
                  navigate(item.route);
                  setSidebarOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 ${
                  isActive
                    ? 'bg-primary text-primary-foreground shadow-md shadow-primary/30'
                    : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                }`}
              >
                <item.icon className="w-[18px] h-[18px]" />
                <span>{item.label}</span>
              </button>
            );
          })}

          {isAdmin && (
            <button
              onClick={() => {
                navigate('/admin');
                setSidebarOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 ${
                location.pathname === '/admin'
                  ? 'bg-primary text-primary-foreground shadow-md shadow-primary/30'
                  : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
              }`}
            >
              <ShieldCheck className="w-[18px] h-[18px]" />
              <span>Admin</span>
            </button>
          )}

          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-semibold text-destructive bg-destructive/10 hover:bg-destructive/20 transition-all duration-200"
          >
            <LogOut className="w-[18px] h-[18px]" />
            <span>Log Out</span>
          </button>
        </nav>
      </aside>

      {/* Main content */}
      <div className="flex-1 flex flex-col min-h-screen min-w-0">
        {/* Mobile header */}
        <header className="lg:hidden sticky top-0 z-30 glass-card-strong border-b border-border/20 px-4 py-3 flex items-center justify-between">
          <HapticButton
            variant="ghost"
            size="icon"
            className="rounded-full h-9 w-9"
            onClick={() => setSidebarOpen(true)}
          >
            <Menu className="w-5 h-5" />
          </HapticButton>
          <PhonixLogo size="lg" className="!w-16 !h-16" />
          <div className="w-9" /> {/* Spacer */}
        </header>

        {/* Page content */}
        <main className="flex-1">
          <AnimatePresence mode="wait">
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.2, ease: 'easeInOut' }}
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
};

export default AppLayout;
