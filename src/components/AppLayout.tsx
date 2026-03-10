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
} from 'lucide-react';
import PhonixLogo from '@/components/PhonixLogo';
import { HapticButton } from '@/components/HapticButton';
import { supabase } from '@/integrations/supabase/client';

interface AppLayoutProps {
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { label: 'Home', icon: Home, route: '/home' },
  { label: 'Send', icon: ArrowUpRight, route: '/transfer' },
  { label: 'Receive', icon: ArrowDownLeft, route: '/receive' },
  { label: 'Bills', icon: Receipt, route: '/bills' },
  { label: 'Cards', icon: CreditCard, route: '/virtual-cards' },
  { label: 'History', icon: History, route: '/transactions' },
  { label: 'Sales', icon: ShoppingBag, route: '/sales-history' },
  { label: 'Stocks', icon: BarChart3, route: '/stocks' },
  { label: 'API', icon: Code, route: '/api-docs' },
  { label: 'Settings', icon: Settings, route: '/settings' },
];

const AppLayout = ({ children }: AppLayoutProps) => {
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [username, setUsername] = useState('');

  useEffect(() => {
    const storedUser = localStorage.getItem('phoenixpay_user');
    if (storedUser) {
      const userData = JSON.parse(storedUser);
      setUsername(userData.username || '');
      if (userData.profileId) {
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
    <div className="min-h-screen flex w-full bg-background">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-foreground/20 backdrop-blur-sm z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-[260px] glass-card-strong border-r border-border/30 flex flex-col transition-transform duration-300 ease-out lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Logo */}
        <div className="p-5 flex items-center gap-3 border-b border-border/20">
          <PhonixLogo size="sm" className="!w-10 !h-10" />
          <div className="flex-1 min-w-0">
            <p className="font-bold text-foreground text-sm">PhonixPay</p>
            <p className="text-xs text-muted-foreground truncate">@{username}</p>
          </div>
          <HapticButton
            variant="ghost"
            size="icon"
            className="lg:hidden rounded-full h-8 w-8"
            onClick={() => setSidebarOpen(false)}
          >
            <X className="w-4 h-4" />
          </HapticButton>
        </div>

        {/* Navigation */}
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const isActive = location.pathname === item.route;
            return (
              <button
                key={item.route}
                onClick={() => {
                  navigate(item.route);
                  setSidebarOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 ${
                  isActive
                    ? 'bg-primary/10 text-primary'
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
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 ${
                location.pathname === '/admin'
                  ? 'bg-primary/10 text-primary'
                  : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
              }`}
            >
              <ShieldCheck className="w-[18px] h-[18px]" />
              <span>Admin</span>
            </button>
          )}
        </nav>

        {/* Footer */}
        <div className="p-3 border-t border-border/20">
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-destructive hover:bg-destructive/10 transition-all duration-200"
          >
            <LogOut className="w-[18px] h-[18px]" />
            <span>Log Out</span>
          </button>
        </div>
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
          <PhonixLogo size="sm" className="!w-8 !h-8" />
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
