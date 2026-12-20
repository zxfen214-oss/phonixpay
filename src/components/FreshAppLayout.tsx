import { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Home, ArrowUpRight, ArrowDownLeft, Receipt, CreditCard, History,
  ShoppingBag, Settings, ShieldCheck, Menu, LogOut, BarChart3, Code,
  Users, ArrowLeftRight, HandCoins, Coins, MoreHorizontal,
  Search, MessageSquare, type LucideIcon,
} from 'lucide-react';
import PhonixLogo from '@/components/PhonixLogo';
import { HapticButton } from '@/components/HapticButton';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';

interface AppLayoutProps {
  children: React.ReactNode;
  isAdmin: boolean;
  isBusiness: boolean;
  isCrsManager?: boolean;
  hasCommunity?: boolean;
  onLogout: () => void;
}

type Section = 'home' | 'wallet' | 'payments' | 'activity' | 'more';
type Destination = { label: string; icon: LucideIcon; route: string };
const PRIMARY: (Destination & { section: Section })[] = [
  { section: 'home', label: 'Home', icon: Home, route: '/home' },
  { section: 'wallet', label: 'Wallet', icon: CreditCard, route: '/virtual-cards' },
  { section: 'payments', label: 'Payments', icon: ArrowLeftRight, route: '/transfer' },
  { section: 'activity', label: 'Activity', icon: History, route: '/transactions' },
];
const PAYMENT_ITEMS: Destination[] = [
  { label: 'Send', icon: ArrowUpRight, route: '/transfer' },
  { label: 'Receive', icon: ArrowDownLeft, route: '/receive' },
  { label: 'Bills', icon: Receipt, route: '/bills' },
];
const MORE_ITEMS: Destination[] = [
  { label: 'Loans', icon: HandCoins, route: '/loans' },
  { label: 'Stocks', icon: BarChart3, route: '/stocks' },
  { label: 'Settings', icon: Settings, route: '/settings' },
];
const BUSINESS_ITEMS: Destination[] = [
  { label: 'Business management', icon: Users, route: '/business' },
  { label: 'Sales', icon: ShoppingBag, route: '/sales-history' },
  { label: 'Checkout tools', icon: CreditCard, route: '/virtual-cards?tab=checkout' },
  { label: 'API', icon: Code, route: '/api-docs' },
];

const NAV_ITEMS: (Destination & { businessOnly?: boolean; crsManagerOnly?: boolean; communityOnly?: boolean })[] = [
  { label: 'Home', icon: Home, route: '/home' },
  { label: 'Send', icon: ArrowUpRight, route: '/transfer' },
  { label: 'Receive', icon: ArrowDownLeft, route: '/receive' },
  { label: 'Bills', icon: Receipt, route: '/bills' },
  { label: 'Cards', icon: CreditCard, route: '/virtual-cards' },
  { label: 'Loans', icon: HandCoins, route: '/loans' },
  { label: 'History', icon: History, route: '/transactions' },
  { label: 'Business', icon: Users, route: '/business', businessOnly: true },
  { label: 'Sales', icon: ShoppingBag, route: '/sales-history', businessOnly: true },
  { label: 'Community', icon: MessageSquare, route: '/community', communityOnly: true },
  { label: 'Stocks', icon: BarChart3, route: '/stocks' },
  { label: 'API', icon: Code, route: '/api-docs', businessOnly: true },
  { label: 'CRS Treasury', icon: Coins, route: '/crs-management', crsManagerOnly: true },
  { label: 'Settings', icon: Settings, route: '/settings' },
];

function sectionFor(path: string): Section {
  if (path === '/home' || path === '/') return 'home';
  if (path === '/virtual-cards') return 'wallet';
  if (PAYMENT_ITEMS.some(item => item.route === path)) return 'payments';
  if (path === '/transactions' || path === '/transaction-lookup') return 'activity';
  return 'more';
}

const AppLayout = ({ children, isAdmin, isBusiness, isCrsManager, hasCommunity, onLogout }: AppLayoutProps) => {
  const navigate = useNavigate();
  const location = useLocation();
  const reducedMotion = useReducedMotion();
  const section = sectionFor(location.pathname);
  const [menu, setMenu] = useState<'all' | 'more' | null>(null);
  const navItems = NAV_ITEMS.filter(item => (!item.businessOnly || isBusiness) && (!item.crsManagerOnly || isCrsManager || isAdmin) && (!item.communityOnly || hasCommunity));
  useEffect(() => { setMenu(null); }, [location.pathname, location.search, section]);

  const go = (route: string) => { navigate(route); setMenu(null); };
  const isCurrent = (route: string) => route.includes('?')
    ? `${location.pathname}${location.search}` === route
    : location.pathname === route;
  const navClass = (active: boolean) => `w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-colors duration-150 ${active ? 'bg-primary text-primary-foreground shadow-md shadow-primary/20' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'}`;
  const destination = (item: Destination) => <button key={item.route} type="button" className={navClass(isCurrent(item.route))} aria-current={isCurrent(item.route) ? 'page' : undefined} onClick={() => go(item.route)}><item.icon className="w-[18px] h-[18px] shrink-0" aria-hidden /><span>{item.label}</span></button>;
  const moreItems = <>
    {MORE_ITEMS.map(destination)}
    {hasCommunity && destination({ label: 'Community', icon: MessageSquare, route: '/community' })}
    {isBusiness && <section aria-label="Business tools" className="pt-3"><p className="px-4 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Business</p>{BUSINESS_ITEMS.map(destination)}</section>}
    {(isAdmin || isCrsManager) && <section aria-label="Administration" className="pt-3"><p className="px-4 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Administration</p>{isAdmin && destination({ label: 'Admin', icon: ShieldCheck, route: '/admin' })}{destination({ label: 'CRS Treasury', icon: Coins, route: '/crs-management' })}</section>}
  </>;
  const logout = <button type="button" onClick={onLogout} className="w-full mt-3 flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-semibold text-destructive bg-destructive/10 hover:bg-destructive/20 transition-colors"><LogOut className="w-[18px] h-[18px]" aria-hidden /><span>Log Out</span></button>;

  return (
    <div className="min-h-screen flex w-full bg-transparent">
      <aside className="hidden lg:flex sticky top-0 h-[100dvh] w-[260px] shrink-0 glass-card-strong border-r border-border/30 flex-col">
        <div className="relative px-4 pt-5 pb-3 flex items-center justify-center"><PhonixLogo size="xl" className="!w-24 !h-24" /></div>
        <nav aria-label="Main navigation" className="flex-1 px-3 pt-2 pb-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const isActive = location.pathname === item.route;
            return (
              <button
                key={item.route}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => go(item.route)}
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
              type="button"
              aria-current={location.pathname === '/admin' ? 'page' : undefined}
              onClick={() => go('/admin')}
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
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-semibold text-destructive bg-destructive/10 hover:bg-destructive/20 transition-all duration-200"
          >
            <LogOut className="w-[18px] h-[18px]" />
            <span>Log Out</span>
          </button>
        </nav>
      </aside>

      <div className="flex-1 flex flex-col min-h-screen min-w-0">
        <header className="lg:hidden sticky top-0 z-30 glass-card-strong border-b border-border/20 px-4 py-3 flex items-center justify-between">
          <HapticButton variant="ghost" size="icon" className="rounded-full h-9 w-9" aria-label="Open all sections" onClick={() => setMenu('all')}><Menu className="w-5 h-5" /></HapticButton>
          <PhonixLogo size="lg" className="!w-16 !h-16" /><div className="w-9" />
        </header>
        {section === 'payments' && <nav aria-label="Payment options" className="lg:hidden flex gap-2 mx-4 mt-3 p-1 rounded-2xl glass-card">{PAYMENT_ITEMS.map(item => <button key={item.route} type="button" onClick={() => go(item.route)} aria-current={isCurrent(item.route) ? 'page' : undefined} className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-sm font-medium transition-colors ${isCurrent(item.route) ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}><item.icon className="w-4 h-4" aria-hidden />{item.label}</button>)}</nav>}
        <main className="flex-1 mobile-nav-clearance">
          <motion.div key={location.pathname} initial={reducedMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: reducedMotion ? 0 : 0.15 }}>
            {children}
          </motion.div>
        </main>
      </div>

      {/* Four frequent destinations in the reference's glass capsule; secondary
          tools remain one tap away in the separate More control. */}
      <nav aria-label="Mobile navigation" className="mobile-bottom-nav lg:hidden">
        <div className="mobile-nav-capsule">
          {PRIMARY.map(item => <button key={item.section} type="button" onClick={() => go(item.route)} aria-current={section === item.section ? 'page' : undefined} className={`mobile-nav-item ${section === item.section ? 'is-active' : ''}`}><item.icon aria-hidden className="h-5 w-5" /><span>{item.label}</span></button>)}
        </div>
        <button type="button" onClick={() => setMenu('more')} aria-expanded={menu === 'more'} aria-haspopup="dialog" className={`mobile-nav-more mobile-nav-item ${section === 'more' ? 'is-active' : ''}`}><MoreHorizontal className="h-5 w-5" aria-hidden /><span>More</span></button>
      </nav>

      <Sheet open={menu !== null} onOpenChange={open => { if (!open) setMenu(null); }}>
        <SheetContent side="bottom" className="rounded-t-3xl max-h-[85dvh] overflow-y-auto pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <SheetHeader><SheetTitle>{menu === 'all' ? 'All sections' : 'More'}</SheetTitle><SheetDescription>Choose a PhonixPay feature.</SheetDescription></SheetHeader>
          <nav aria-label="Additional navigation" className="mt-4 space-y-1 max-w-lg mx-auto">
            {menu === 'all' && <><div className="grid grid-cols-2 gap-1">{PRIMARY.map(destination)}</div><section aria-label="Payment tools" className="py-2">{PAYMENT_ITEMS.map(destination)}</section>{destination({ label: 'Find a receipt', icon: Search, route: '/transaction-lookup' })}<div className="my-3 border-t border-border/50" /></>}
            {moreItems}{logout}
          </nav>
        </SheetContent>
      </Sheet>
    </div>
  );
};

export default AppLayout;
