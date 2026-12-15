import { useState, useEffect, useMemo } from 'react';
import { useNavigate, useLocation, useOutlet } from 'react-router-dom';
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
  LayoutGrid,
  type LucideIcon,
} from 'lucide-react';
import PhonixLogo from '@/components/PhonixLogo';
import { supabase } from '@/integrations/supabase/client';
import { useAccountType } from '@/lib/accounts';
import { cn } from '@/lib/utils';

interface AppLayoutProps {
  children?: React.ReactNode;
}

type NavGroup = 'money' | 'markets' | 'business' | 'account';

interface NavItem {
  label: string;
  icon: LucideIcon;
  route: string;
  group: NavGroup;
  businessOnly?: boolean;
  crsManagerOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { label: 'Home', icon: Home, route: '/home', group: 'money' },
  { label: 'Send', icon: ArrowUpRight, route: '/transfer', group: 'money' },
  { label: 'Receive', icon: ArrowDownLeft, route: '/receive', group: 'money' },
  { label: 'Bills', icon: Receipt, route: '/bills', group: 'money' },
  { label: 'Cards', icon: CreditCard, route: '/virtual-cards', group: 'money' },
  { label: 'Loans', icon: HandCoins, route: '/loans', group: 'money' },
  { label: 'History', icon: History, route: '/transactions', group: 'money' },
  { label: 'Stocks', icon: BarChart3, route: '/stocks', group: 'markets' },
  { label: 'Exchange', icon: ArrowLeftRight, route: '/exchange', group: 'markets' },
  { label: 'Business', icon: Users, route: '/business', group: 'business', businessOnly: true },
  { label: 'Sales', icon: ShoppingBag, route: '/sales-history', group: 'business', businessOnly: true },
  { label: 'API', icon: Code, route: '/api-docs', group: 'business', businessOnly: true },
  { label: 'CRS Treasury', icon: Coins, route: '/crs-management', group: 'business', crsManagerOnly: true },
  { label: 'Settings', icon: Settings, route: '/settings', group: 'account' },
];

const GROUP_LABELS: Record<NavGroup, string> = {
  money: 'Money',
  markets: 'Markets',
  business: 'Business',
  account: 'Account',
};

const MOBILE_TABS: { label: string; icon: LucideIcon; route: string }[] = [
  { label: 'Home', icon: Home, route: '/home' },
  { label: 'Send', icon: ArrowUpRight, route: '/transfer' },
  { label: 'Receive', icon: ArrowDownLeft, route: '/receive' },
  { label: 'History', icon: History, route: '/transactions' },
];

const readStoredUser = (): { username?: string; profileId?: string } | null => {
  try {
    const raw = localStorage.getItem('phoenixpay_user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const AppLayout = ({ children }: AppLayoutProps) => {
  const navigate = useNavigate();
  const location = useLocation();
  const outlet = useOutlet();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isCrsManager, setIsCrsManager] = useState(false);
  const { isBusiness } = useAccountType();
  const storedUser = useMemo(readStoredUser, []);

  const navItems = useMemo(() => {
    const items = NAV_ITEMS.filter(
      (item) => (!item.businessOnly || isBusiness) && (!item.crsManagerOnly || isCrsManager),
    );
    if (isAdmin) {
      items.push({ label: 'Admin', icon: ShieldCheck, route: '/admin', group: 'account' });
    }
    return items;
  }, [isBusiness, isCrsManager, isAdmin]);

  const groupedNav = useMemo(() => {
    const order: NavGroup[] = ['money', 'markets', 'business', 'account'];
    return order
      .map((group) => ({ group, items: navItems.filter((i) => i.group === group) }))
      .filter((g) => g.items.length > 0);
  }, [navItems]);

  useEffect(() => {
    if (storedUser?.profileId) {
      supabase.rpc('crs_currency_manager_access', { p_profile_id: storedUser.profileId }).then(({ data, error }) => {
        if (!error) setIsCrsManager(Boolean(data));
      });
      supabase
        .from('user_roles')
        .select('role')
        .eq('user_id', storedUser.profileId)
        .eq('role', 'admin')
        .maybeSingle()
        .then(({ data }) => {
          if (data) setIsAdmin(true);
        });
    }
  }, [storedUser]);

  useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!sidebarOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSidebarOpen(false);
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [sidebarOpen]);

  const handleLogout = () => {
    localStorage.removeItem('phoenixpay_logged_in');
    navigate('/');
  };

  const go = (route: string) => {
    if (route !== location.pathname) navigate(route);
    setSidebarOpen(false);
  };

  const content = children ?? outlet;
  const initial = (storedUser?.username?.[0] ?? 'P').toUpperCase();
  const mobileTabActive = MOBILE_TABS.some((t) => t.route === location.pathname);

  return (
    <div className="min-h-[100dvh] flex w-full bg-transparent">
      <AnimatePresence>
        {sidebarOpen && (
          <motion.div
            key="overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 bg-foreground/25 backdrop-blur-sm z-40 lg:hidden"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      <aside
        id="app-sidebar"
        aria-label="Main navigation"
        className={cn(
          'fixed lg:sticky top-0 left-0 z-50 h-[100dvh] w-[272px] shrink-0 glass-card-strong border-r border-border/40 flex flex-col',
          'transition-transform duration-300 ease-smooth lg:translate-x-0',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="relative flex items-center justify-center px-4 pt-5 pb-2">
          <button
            type="button"
            onClick={() => go('/home')}
            className="rounded-2xl"
            aria-label="PhonixPay home"
          >
            <PhonixLogo size="xl" className="!w-20 !h-20" />
          </button>
          <button
            type="button"
            className="lg:hidden absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto no-scrollbar px-3 pb-4 pt-2">
          <div className="flex flex-col gap-5">
            {groupedNav.map(({ group, items }) => (
              <div key={group} className="flex flex-col gap-1">
                <p className="eyebrow px-3 pb-1">{GROUP_LABELS[group]}</p>
                {items.map((item) => {
                  const isActive = location.pathname === item.route;
                  return (
                    <button
                      type="button"
                      key={item.route}
                      onClick={() => go(item.route)}
                      aria-current={isActive ? 'page' : undefined}
                      className={cn(
                        'relative w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors duration-200',
                        isActive ? 'text-primary-foreground' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                      )}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="sidebar-active"
                          className="absolute inset-0 rounded-xl bg-primary shadow-md shadow-primary/30"
                          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                        />
                      )}
                      <item.icon className="relative w-[18px] h-[18px]" aria-hidden="true" />
                      <span className="relative">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </nav>

        <div className="border-t border-border/40 p-3">
          <div className="flex items-center gap-3 rounded-xl px-2 py-2">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-sm font-bold text-primary">
              {initial}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-foreground">
                {storedUser?.username ? `@${storedUser.username}` : 'Your account'}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {isBusiness ? 'Business account' : 'Personal account'}
              </p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
              aria-label="Log out"
              title="Log out"
            >
              <LogOut className="w-[18px] h-[18px]" />
            </button>
          </div>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-h-[100dvh] min-w-0">
        <header className="lg:hidden sticky top-0 z-30 glass-card-strong border-b border-border/30 px-3 h-16 flex items-center justify-between">
          <button
            type="button"
            className="flex h-10 w-10 items-center justify-center rounded-full text-foreground hover:bg-muted transition-colors"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open navigation"
            aria-expanded={sidebarOpen}
            aria-controls="app-sidebar"
          >
            <Menu className="w-5 h-5" />
          </button>
          <button type="button" onClick={() => go('/home')} aria-label="PhonixPay home">
            <PhonixLogo size="lg" className="!w-12 !h-12" />
          </button>
          <button
            type="button"
            onClick={() => go('/settings')}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/15 text-sm font-bold text-primary"
            aria-label="Account settings"
          >
            {initial}
          </button>
        </header>

        <main className="flex-1 pb-safe-nav">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            >
              {content}
            </motion.div>
          </AnimatePresence>
        </main>

        <nav
          aria-label="Quick navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 glass-card-strong border-t border-border/40 pb-safe"
        >
          <div className="mx-auto grid max-w-lg grid-cols-5 px-2">
            {MOBILE_TABS.map((tab) => {
              const isActive = location.pathname === tab.route;
              return (
                <button
                  type="button"
                  key={tab.route}
                  onClick={() => go(tab.route)}
                  aria-current={isActive ? 'page' : undefined}
                  className={cn(
                    'relative flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium transition-colors',
                    isActive ? 'text-primary' : 'text-muted-foreground',
                  )}
                >
                  {isActive && (
                    <motion.span
                      layoutId="tab-active"
                      className="absolute top-0 h-0.5 w-8 rounded-full bg-primary"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    />
                  )}
                  <tab.icon className="h-5 w-5" aria-hidden="true" />
                  {tab.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-controls="app-sidebar"
              aria-expanded={sidebarOpen}
              className={cn(
                'relative flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium transition-colors',
                !mobileTabActive ? 'text-primary' : 'text-muted-foreground',
              )}
            >
              <LayoutGrid className="h-5 w-5" aria-hidden="true" />
              More
            </button>
          </div>
        </nav>
      </div>
    </div>
  );
};

export default AppLayout;
