import { useState, useEffect } from 'react';
import { AdminCardProducts } from '@/components/AdminCardProducts';
import { useNavigate } from 'react-router-dom';
import { Users, MapPin, DollarSign, Shield, Save, Search, Gift, Ticket, BarChart3, Plus, Trash2, Clock, Edit, Calendar, Building2, Wallet, Globe, CreditCard, ArrowLeftRight } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { triggerHaptic } from '@/lib/haptics';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { formatNumberWithCommas } from '@/lib/formatNumber';
import { formatBalance } from '@/lib/balanceUtils';
import { currencyForClub, formatCurrencyAmount } from '@/lib/currency';
import { parseSmartBalance, formatSmartBalance } from '@/lib/smartBalance';
import { getAllImportedBanks, updateBank, deleteBank, type Bank } from '@/lib/database';
import { fetchTariffs, saveTariff, tariffRate, type TariffMap } from '@/lib/tariffs';
import { CRSManagerAdmin } from '@/components/CRSManagerAdmin';

const CITIES = ['CC City', 'ADB City', 'IQ City', 'QI City', 'BCC City', 'Huz City', 'CV City', 'MLC City', 'CR City', 'SUS City', 'RLC City'];

const SALARY_FREQUENCIES = ['daily', 'weekly', 'bi-weekly', 'monthly', 'yearly'];

interface Profile {
  id: string;
  username: string;
  club_name: string;
  balance: number;
  created_at: string;
  avatar_url: string | null;
  salary_amount?: number;
  salary_frequency?: string;
}

interface PromoRedemption {
  id: string;
  profile_id: string;
  checkout_id: string | null;
  promo_code: string;
  bonus_amount: number;
  redeemed_at: string;
  redeemer_name: string | null;
}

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
  created_at: string;
}

const Admin = () => {
  const navigate = useNavigate();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminProfileId, setAdminProfileId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editRegion, setEditRegion] = useState('');
  const [editBalance, setEditBalance] = useState('');
  const [editSalaryAmount, setEditSalaryAmount] = useState('');
  const [editSalaryFrequency, setEditSalaryFrequency] = useState('monthly');
  const [promoRedemptions, setPromoRedemptions] = useState<PromoRedemption[]>([]);
  const [allTransactions, setAllTransactions] = useState<any[]>([]);
  const [txSearch, setTxSearch] = useState('');
  
  // Stock management state
  const [stocks, setStocks] = useState<Stock[]>([]);
  const [stockDialogOpen, setStockDialogOpen] = useState(false);
  const [editingStock, setEditingStock] = useState<Stock | null>(null);
  const [stockForm, setStockForm] = useState({
    company_name: '',
    ticker: '',
    current_price: '',
    description: '',
    price_range_min: '',
    price_range_max: '',
    scheduled_price: '',
    scheduled_at: '',
  });

  // Bank management state
  const [adminBanks, setAdminBanks] = useState<(Bank & { owner_username: string | null })[]>([]);
  const [bankSearch, setBankSearch] = useState('');
  const [editBankId, setEditBankId] = useState<string | null>(null);
  const [editBankName, setEditBankName] = useState('');
  const [editBankBalance, setEditBankBalance] = useState('');
  const [editBankDailyIncome, setEditBankDailyIncome] = useState('');

  // Region management state
  interface Region {
    id: string;
    name: string;
    credit_debit_enabled: boolean;
    amex_enabled: boolean;
    stripe_enabled: boolean;
    bank_transfer_enabled: boolean;
    citizen_id_min: number;
    citizen_id_max: number;
    balance_min: number;
    balance_max: number;
  }
  const [regions, setRegions] = useState<Region[]>([]);

  // Tariffs
  const [tariffs, setTariffs] = useState<TariffMap>({});
  const [tariffFrom, setTariffFrom] = useState<string>(CITIES[0]);
  const [tariffDrafts, setTariffDrafts] = useState<Record<string, string>>({});
  const [savingTariff, setSavingTariff] = useState<string | null>(null);

  const loadTariffs = async () => {
    const { map } = await fetchTariffs();
    setTariffs(map);
  };

  useEffect(() => {
    loadTariffs();
  }, []);

  const handleSaveTariff = async (toClub: string) => {
    const raw = tariffDrafts[`${tariffFrom}->${toClub}`];
    const percent = parseFloat(raw ?? '');
    if (isNaN(percent) || percent < 0) {
      toast.error('Enter a valid percentage');
      return;
    }
    setSavingTariff(toClub);
    const ok = await saveTariff(tariffFrom, toClub, percent / 100);
    setSavingTariff(null);
    if (ok) {
      toast.success(`${tariffFrom} → ${toClub} tariff set to ${percent}%`);
      await loadTariffs();
    } else {
      toast.error('Failed to save tariff');
    }
  };

  const [regionDialogOpen, setRegionDialogOpen] = useState(false);
  const [editingRegion, setEditingRegion] = useState<Region | null>(null);
  const [regionForm, setRegionForm] = useState({
    name: '',
    credit_debit_enabled: true,
    amex_enabled: false,
    stripe_enabled: false,
    bank_transfer_enabled: true,
    citizen_id_min: '',
    citizen_id_max: '',
    balance_min: '',
    balance_max: '',
  });

  useEffect(() => {
    const storedUser = localStorage.getItem('phoenixpay_user');
    if (!storedUser) {
      navigate('/');
      return;
    }
    const userData = JSON.parse(storedUser);
    checkAdmin(userData.profileId);
  }, [navigate]);

  const checkAdmin = async (profileId: string) => {
    const { data } = await supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', profileId)
      .eq('role', 'admin')
      .maybeSingle();

    if (!data) {
      toast.error('Access denied');
      navigate('/home');
      return;
    }
    setIsAdmin(true);
    setAdminProfileId(profileId);
    fetchData();
  };

  const fetchData = async () => {
    const [profilesRes, promosRes, stocksRes, regionsRes, txRes] = await Promise.all([
      supabase.from('profiles').select('*').order('username'),
      supabase.from('promotion_redemptions').select('*').order('redeemed_at', { ascending: false }),
      supabase.from('stocks').select('*').order('created_at', { ascending: false }),
      supabase.from('regions').select('*').order('name'),
      supabase.from('transactions').select('*').order('created_at', { ascending: false }).limit(1000),
    ]);

    if (profilesRes.data) setProfiles(profilesRes.data as Profile[]);
    if (promosRes.data) setPromoRedemptions(promosRes.data as PromoRedemption[]);
    if (stocksRes.data) setStocks(stocksRes.data as Stock[]);
    if (regionsRes.data) setRegions(regionsRes.data as Region[]);
    if (txRes.data) {
      // Dedupe by transaction_id (keep one row per transaction)
      const seen = new Set<string>();
      const unique = (txRes.data as any[]).filter(t => {
        if (!t.transaction_id) return true;
        if (seen.has(t.transaction_id)) return false;
        seen.add(t.transaction_id);
        return true;
      });
      setAllTransactions(unique);
    }

    const banksData = await getAllImportedBanks();
    setAdminBanks(banksData);

    setLoading(false);
  };

  const handleAdminSaveBank = async (bankId: string) => {
    const trimmedName = editBankName.trim();
    const balance = parseFloat(editBankBalance.replace(/,/g, ''));
    const income = parseFloat(editBankDailyIncome.replace(/,/g, ''));
    if (!trimmedName) { toast.error('Bank name is required'); return; }
    if (!Number.isFinite(balance) || balance < 0) { toast.error('Invalid balance'); return; }
    if (!Number.isFinite(income) || income < 0) { toast.error('Invalid daily income'); return; }

    const updated = await updateBank(bankId, {
      bank_name: trimmedName,
      imported_balance: balance,
      daily_income: income,
    });
    if (!updated) { toast.error('Failed to update bank'); return; }

    triggerHaptic('success');
    toast.success('Bank updated');
    setAdminBanks(prev => prev.map(b => (b.id === bankId
      ? { ...b, bank_name: updated.bank_name, imported_balance: updated.imported_balance, daily_income: updated.daily_income }
      : b)));
    setEditBankId(null);
  };

  const handleAdminDeleteBank = async (bankId: string) => {
    const ok = await deleteBank(bankId);
    if (!ok) { toast.error('Failed to delete bank'); return; }
    triggerHaptic('success');
    toast.success('Bank removed');
    setAdminBanks(prev => prev.filter(b => b.id !== bankId));
  };

  const handleSaveRegion = async (profileId: string, newRegion: string) => {
    const { error } = await supabase
      .from('profiles')
      .update({ club_name: newRegion })
      .eq('id', profileId);

    if (!error) {
      triggerHaptic('success');
      toast.success('Region updated');
      setProfiles(prev => prev.map(p => p.id === profileId ? { ...p, club_name: newRegion } : p));
      setEditingId(null);
    } else {
      toast.error('Failed to update region');
    }
  };

  const handleSaveBalance = async (profileId: string) => {
    const balance = parseSmartBalance(editBalance);
    if (balance === null || balance < 0) {
      toast.error('Invalid balance. Use formats like: 1T, 500B, 10M, 1.5K, or plain numbers');
      return;
    }
    const { error } = await supabase
      .from('profiles')
      .update({ balance })
      .eq('id', profileId);

    if (!error) {
      triggerHaptic('success');
      toast.success(`Balance updated to $${formatSmartBalance(balance)}`);
      setProfiles(prev => prev.map(p => p.id === profileId ? { ...p, balance } : p));
      setEditingId(null);
    } else {
      toast.error('Failed to update balance');
    }
  };

  const handleSaveSalary = async (profileId: string) => {
    const salaryAmount = parseFloat(editSalaryAmount);
    if (isNaN(salaryAmount) || salaryAmount < 0) {
      toast.error('Invalid salary amount');
      return;
    }
    const { error } = await supabase
      .from('profiles')
      .update({ salary_amount: salaryAmount, salary_frequency: editSalaryFrequency })
      .eq('id', profileId);

    if (!error) {
      triggerHaptic('success');
      toast.success(`Salary set: $${formatNumberWithCommas(salaryAmount.toString())} ${editSalaryFrequency}`);
      setProfiles(prev => prev.map(p => p.id === profileId ? { ...p, salary_amount: salaryAmount, salary_frequency: editSalaryFrequency } : p));
    } else {
      toast.error('Failed to update salary');
    }
  };

  // Stock management functions
  const openStockDialog = (stock?: Stock) => {
    if (stock) {
      setEditingStock(stock);
      setStockForm({
        company_name: stock.company_name,
        ticker: stock.ticker,
        current_price: stock.current_price.toString(),
        description: stock.description || '',
        price_range_min: stock.price_range_min.toString(),
        price_range_max: stock.price_range_max.toString(),
        scheduled_price: stock.scheduled_price?.toString() || '',
        scheduled_at: stock.scheduled_at ? new Date(stock.scheduled_at).toISOString().slice(0, 16) : '',
      });
    } else {
      setEditingStock(null);
      setStockForm({ company_name: '', ticker: '', current_price: '', description: '', price_range_min: '', price_range_max: '', scheduled_price: '', scheduled_at: '' });
    }
    setStockDialogOpen(true);
  };

  const handleSaveStock = async () => {
    if (!stockForm.company_name || !stockForm.ticker || !stockForm.current_price) {
      toast.error('Fill in company name, ticker, and price');
      return;
    }

    const payload = {
      company_name: stockForm.company_name,
      ticker: stockForm.ticker.toUpperCase(),
      current_price: parseFloat(stockForm.current_price),
      description: stockForm.description || null,
      price_range_min: parseFloat(stockForm.price_range_min) || 0,
      price_range_max: parseFloat(stockForm.price_range_max) || 0,
      scheduled_price: stockForm.scheduled_price ? parseFloat(stockForm.scheduled_price) : null,
      scheduled_at: stockForm.scheduled_at ? new Date(stockForm.scheduled_at).toISOString() : null,
    };

    if (editingStock) {
      const { error } = await supabase.from('stocks').update(payload).eq('id', editingStock.id);
      if (error) { toast.error('Failed to update stock'); return; }
      toast.success('Stock updated');
    } else {
      const { error } = await supabase.from('stocks').insert(payload);
      if (error) { toast.error('Failed to add stock'); return; }
      toast.success('Stock added');
    }

    triggerHaptic('success');
    setStockDialogOpen(false);
    fetchData();
  };

  const handleDeleteStock = async (stockId: string) => {
    const { error } = await supabase.from('stocks').delete().eq('id', stockId);
    if (!error) {
      toast.success('Stock deleted');
      setStocks(prev => prev.filter(s => s.id !== stockId));
    }
  };

  // Region management functions
  const openRegionDialog = (region?: Region) => {
    if (region) {
      setEditingRegion(region);
      setRegionForm({
        name: region.name,
        credit_debit_enabled: region.credit_debit_enabled,
        amex_enabled: region.amex_enabled,
        stripe_enabled: region.stripe_enabled,
        bank_transfer_enabled: region.bank_transfer_enabled,
        citizen_id_min: String(region.citizen_id_min),
        citizen_id_max: String(region.citizen_id_max),
        balance_min: String(region.balance_min),
        balance_max: String(region.balance_max),
      });
    } else {
      setEditingRegion(null);
      setRegionForm({ name: '', credit_debit_enabled: true, amex_enabled: false, stripe_enabled: false, bank_transfer_enabled: true, citizen_id_min: '', citizen_id_max: '', balance_min: '', balance_max: '' });
    }
    setRegionDialogOpen(true);
  };

  const handleSaveRegionEntry = async () => {
    if (!regionForm.name.trim()) { toast.error('Region name is required'); return; }
    const payload = {
      name: regionForm.name.trim(),
      credit_debit_enabled: regionForm.credit_debit_enabled,
      amex_enabled: regionForm.amex_enabled,
      stripe_enabled: regionForm.stripe_enabled,
      bank_transfer_enabled: regionForm.bank_transfer_enabled,
      citizen_id_min: parseInt(regionForm.citizen_id_min) || 1000,
      citizen_id_max: parseInt(regionForm.citizen_id_max) || 1999,
      balance_min: parseFloat(regionForm.balance_min) || 1000,
      balance_max: parseFloat(regionForm.balance_max) || 1000,
    };
    if (editingRegion) {
      const { error } = await supabase.from('regions').update(payload).eq('id', editingRegion.id);
      if (error) { toast.error('Failed to update region'); return; }
      toast.success('Region updated');
    } else {
      const { error } = await supabase.from('regions').insert(payload);
      if (error) { toast.error('Failed to add region'); return; }
      toast.success('Region added');
    }
    triggerHaptic('success');
    setRegionDialogOpen(false);
    fetchData();
  };

  const handleDeleteRegion = async (regionId: string) => {
    const { error } = await supabase.from('regions').delete().eq('id', regionId);
    if (!error) {
      toast.success('Region deleted');
      setRegions(prev => prev.filter(r => r.id !== regionId));
    }
  };

  const handleApplyScheduledPrice = async (stock: Stock) => {
    if (!stock.scheduled_price) return;
    const { error } = await supabase.from('stocks').update({ current_price: stock.scheduled_price, scheduled_price: null, scheduled_at: null }).eq('id', stock.id);
    if (!error) {
      toast.success(`${stock.ticker} price updated to $${stock.scheduled_price}`);
      fetchData();
    }
  };

  const filteredProfiles = profiles.filter(p =>
    p.username.toLowerCase().includes(searchQuery.toLowerCase()) ||
    p.club_name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  if (!isAdmin) return null;

  return (
    <div className="p-4 md:p-8">
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Admin Panel</h1>
          <p className="text-sm text-muted-foreground">Manage users, stocks & promotions</p>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-4 gap-3 animate-fade-in-up" style={{ animationDelay: '0.1s' }}>
          <div className="glass-card rounded-2xl p-4 text-center">
            <Users className="w-5 h-5 text-primary mx-auto mb-1" />
            <p className="text-2xl font-bold text-foreground">{profiles.length}</p>
            <p className="text-xs text-muted-foreground">Users</p>
          </div>
          <div className="glass-card rounded-2xl p-4 text-center">
            <BarChart3 className="w-5 h-5 text-primary mx-auto mb-1" />
            <p className="text-2xl font-bold text-foreground">{stocks.length}</p>
            <p className="text-xs text-muted-foreground">Stocks</p>
          </div>
          <div className="glass-card rounded-2xl p-4 text-center">
            <Shield className="w-5 h-5 text-primary mx-auto mb-1" />
            <p className="text-2xl font-bold text-foreground">1</p>
            <p className="text-xs text-muted-foreground">Admins</p>
          </div>
          <div className="glass-card rounded-2xl p-4 text-center">
            <Gift className="w-5 h-5 text-primary mx-auto mb-1" />
            <p className="text-2xl font-bold text-foreground">{promoRedemptions.length}</p>
            <p className="text-xs text-muted-foreground">Promos</p>
          </div>
        </div>

        <Tabs defaultValue="users" className="space-y-4">
          <TabsList className="w-full flex-wrap h-auto">
            <TabsTrigger value="users" className="flex-1">Users</TabsTrigger>
            <TabsTrigger value="banks" className="flex-1">Banks</TabsTrigger>
            <TabsTrigger value="card-products" className="flex-1">Cards</TabsTrigger>
            <TabsTrigger value="stocks" className="flex-1">Stocks</TabsTrigger>
            <TabsTrigger value="regions" className="flex-1">Regions</TabsTrigger>
            <TabsTrigger value="tariffs" className="flex-1">Tariffs</TabsTrigger>
            <TabsTrigger value="promotions" className="flex-1">Promos</TabsTrigger>
            <TabsTrigger value="transactions" className="flex-1">Transactions</TabsTrigger>
            <TabsTrigger value="crs-management" className="flex-1">CRS Treasury</TabsTrigger>
          </TabsList>

          <TabsContent value="card-products"><AdminCardProducts /></TabsContent>
          <TabsContent value="crs-management" className="space-y-4">
            <CRSManagerAdmin
              adminProfileId={adminProfileId}
              profiles={profiles.map(({ id, username, club_name }) => ({ id, username, club_name }))}
            />
          </TabsContent>
          {/* Users Tab */}
          <TabsContent value="users" className="space-y-4">
            <div className="relative animate-fade-in-up" style={{ animationDelay: '0.15s' }}>
              <Search className="pointer-events-none absolute z-10 left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                placeholder="Search users..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10 h-12 rounded-xl glass-card border-border/50"
              />
            </div>

            <div className="space-y-3">
              {loading ? (
                <div className="text-center py-12 text-muted-foreground">Loading users...</div>
              ) : (
                filteredProfiles.map((profile, i) => (
                  <div
                    key={profile.id}
                    className="glass-card rounded-2xl p-4 space-y-3 animate-fade-in-up"
                    style={{ animationDelay: `${0.2 + i * 0.05}s` }}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-sm">
                          {profile.username.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <p className="font-semibold text-foreground">@{profile.username}</p>
                          <div className="flex items-center gap-1.5">
                            <p className="text-xs text-muted-foreground">{profile.club_name}</p>
                            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground font-medium">
                              {currencyForClub(profile.club_name).symbol}{formatCurrencyAmount(profile.balance)} {currencyForClub(profile.club_name).code}
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <HapticButton
                          variant="ghost"
                          size="icon"
                          className="rounded-full h-8 w-8"
                          onClick={() => {
                            if (editingId === profile.id) {
                              setEditingId(null);
                            } else {
                              setEditingId(profile.id);
                              setEditRegion(profile.club_name);
                              setEditBalance(profile.balance.toString());
                              setEditSalaryAmount((profile.salary_amount || 0).toString());
                              setEditSalaryFrequency(profile.salary_frequency || 'monthly');
                            }
                          }}
                        >
                          <Settings2Icon className={`w-4 h-4 ${editingId === profile.id ? 'text-primary' : 'text-muted-foreground'}`} />
                        </HapticButton>
                      </div>
                    </div>

                    {editingId === profile.id && (
                      <div className="space-y-3 pt-2 border-t border-border/50">
                        {/* Region */}
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                            <MapPin className="w-3 h-3" /> Region
                          </label>
                          <div className="flex gap-2">
                            <Select value={editRegion} onValueChange={setEditRegion}>
                              <SelectTrigger className="h-10 rounded-xl flex-1">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {CITIES.map(city => (
                                  <SelectItem key={city} value={city}>{city}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <HapticButton
                              size="icon"
                              className="h-10 w-10 rounded-xl"
                              onClick={() => handleSaveRegion(profile.id, editRegion)}
                            >
                              <Save className="w-4 h-4" />
                            </HapticButton>
                          </div>
                        </div>

                        {/* Balance */}
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                            <DollarSign className="w-3 h-3" /> Balance
                          </label>
                          <div className="flex gap-2 items-center">
                            <Input
                              placeholder="e.g. 1T, 500B, 10M, 1.5K"
                              value={editBalance}
                              onChange={e => setEditBalance(e.target.value)}
                              className="h-10 rounded-xl flex-1"
                            />
                            <HapticButton
                              size="icon"
                              className="h-10 w-10 rounded-xl"
                              onClick={() => handleSaveBalance(profile.id)}
                            >
                              <Save className="w-4 h-4" />
                            </HapticButton>
                          </div>
                        </div>

                        {/* Salary */}
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                            <Calendar className="w-3 h-3" /> Salary
                          </label>
                          <div className="flex gap-2 items-center">
                            <Input
                              placeholder="Amount"
                              value={editSalaryAmount}
                              onChange={e => setEditSalaryAmount(e.target.value)}
                              className="h-10 rounded-xl flex-1"
                              type="number"
                            />
                            <Select value={editSalaryFrequency} onValueChange={setEditSalaryFrequency}>
                              <SelectTrigger className="h-10 rounded-xl w-28">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {SALARY_FREQUENCIES.map(f => (
                                  <SelectItem key={f} value={f}>{f.charAt(0).toUpperCase() + f.slice(1)}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <HapticButton
                              size="icon"
                              className="h-10 w-10 rounded-xl"
                              onClick={() => handleSaveSalary(profile.id)}
                            >
                              <Save className="w-4 h-4" />
                            </HapticButton>
                          </div>
                          {(profile.salary_amount ?? 0) > 0 && (
                            <p className="text-xs text-muted-foreground">
                              Current: ${formatNumberWithCommas((profile.salary_amount || 0).toString())} / {profile.salary_frequency || 'monthly'}
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </TabsContent>

          {/* Stocks Tab */}
          <TabsContent value="stocks" className="space-y-4">
            <HapticButton className="w-full h-12 rounded-xl font-semibold gap-2" onClick={() => openStockDialog()}>
              <Plus className="w-4 h-4" /> Add New Stock
            </HapticButton>

            {stocks.length === 0 ? (
              <div className="text-center py-12 glass-card rounded-xl">
                <BarChart3 className="w-8 h-8 mx-auto mb-2 text-muted-foreground opacity-50" />
                <p className="text-sm text-muted-foreground">No stocks created yet</p>
              </div>
            ) : (
              <div className="space-y-3">
                {stocks.map((stock) => (
                  <div key={stock.id} className="glass-card rounded-2xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-xl bg-primary/10 flex items-center justify-center text-primary font-bold text-sm">
                          {stock.ticker.slice(0, 3)}
                        </div>
                        <div>
                          <p className="font-semibold text-foreground text-sm">{stock.company_name}</p>
                          <p className="text-xs text-muted-foreground">{stock.ticker} · ${formatNumberWithCommas(stock.current_price.toFixed(2))}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <HapticButton variant="ghost" size="icon" className="h-8 w-8 rounded-full" onClick={() => openStockDialog(stock)}>
                          <Edit className="w-4 h-4 text-muted-foreground" />
                        </HapticButton>
                        <HapticButton variant="ghost" size="icon" className="h-8 w-8 rounded-full" onClick={() => handleDeleteStock(stock.id)}>
                          <Trash2 className="w-4 h-4 text-destructive" />
                        </HapticButton>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 text-xs">
                      <span className="px-2 py-1 rounded-lg bg-muted text-muted-foreground">
                        Range: ${formatNumberWithCommas(stock.price_range_min.toFixed(2))} – ${formatNumberWithCommas(stock.price_range_max.toFixed(2))}
                      </span>
                      {stock.scheduled_price && stock.scheduled_at && (
                        <span className="px-2 py-1 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          ${formatNumberWithCommas(stock.scheduled_price.toFixed(2))} @ {new Date(stock.scheduled_at).toLocaleString()}
                          <button className="ml-1 underline" onClick={() => handleApplyScheduledPrice(stock)}>Apply Now</button>
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </TabsContent>

          {/* Banks Tab */}
          <TabsContent value="banks" className="space-y-4">
            <div className="relative animate-fade-in-up">
              <Search className="pointer-events-none absolute z-10 left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                placeholder="Search by bank name or owner..."
                value={bankSearch}
                onChange={(e) => setBankSearch(e.target.value)}
                className="pl-10 h-12 rounded-xl glass-card border-border/50"
              />
            </div>

            {adminBanks.length === 0 ? (
              <div className="text-center py-12 glass-card rounded-xl">
                <Building2 className="w-8 h-8 mx-auto mb-2 text-muted-foreground opacity-50" />
                <p className="text-sm text-muted-foreground">No imported banks yet</p>
              </div>
            ) : (
              <div className="space-y-3">
                {adminBanks
                  .filter(b => {
                    const q = bankSearch.toLowerCase();
                    return !q
                      || b.bank_name.toLowerCase().includes(q)
                      || (b.owner_username ?? '').toLowerCase().includes(q);
                  })
                  .map((bank) => (
                    <div key={bank.id} className="glass-card rounded-2xl p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-11 h-11 rounded-xl bg-indigo-500/10 flex items-center justify-center flex-shrink-0">
                            <Building2 className="w-5 h-5 text-indigo-500" />
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-foreground text-sm truncate">{bank.bank_name}</p>
                            <p className="text-xs text-muted-foreground truncate">
                              @{bank.owner_username ?? 'unknown'}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <HapticButton
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 rounded-full"
                            onClick={() => {
                              if (editBankId === bank.id) {
                                setEditBankId(null);
                              } else {
                                setEditBankId(bank.id);
                                setEditBankName(bank.bank_name);
                                setEditBankBalance(String(bank.imported_balance ?? 0));
                                setEditBankDailyIncome(String(bank.daily_income ?? 0));
                              }
                            }}
                          >
                            <Edit className={`w-4 h-4 ${editBankId === bank.id ? 'text-primary' : 'text-muted-foreground'}`} />
                          </HapticButton>
                          <HapticButton
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 rounded-full"
                            onClick={() => handleAdminDeleteBank(bank.id)}
                          >
                            <Trash2 className="w-4 h-4 text-destructive" />
                          </HapticButton>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2 text-xs">
                        <span className="px-2 py-1 rounded-lg bg-muted text-muted-foreground flex items-center gap-1">
                          <Wallet className="w-3 h-3" />
                          ${formatNumberWithCommas(Number(bank.imported_balance).toString())}
                        </span>
                        <span className="px-2 py-1 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          ${formatNumberWithCommas(Number(bank.daily_income ?? 0).toString())} / day
                        </span>
                      </div>

                      {editBankId === bank.id && (
                        <div className="space-y-3 pt-2 border-t border-border/50">
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-muted-foreground">Bank Name</label>
                            <Input
                              value={editBankName}
                              onChange={e => setEditBankName(e.target.value)}
                              className="h-10 rounded-xl"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                              <Wallet className="w-3 h-3" /> Balance
                            </label>
                            <Input
                              value={editBankBalance}
                              onChange={e => setEditBankBalance(e.target.value)}
                              className="h-10 rounded-xl"
                              inputMode="decimal"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                              <Calendar className="w-3 h-3" /> Daily Income
                            </label>
                            <Input
                              value={editBankDailyIncome}
                              onChange={e => setEditBankDailyIncome(e.target.value)}
                              className="h-10 rounded-xl"
                              inputMode="decimal"
                            />
                          </div>
                          <HapticButton
                            className="w-full h-10 rounded-xl gap-2"
                            onClick={() => handleAdminSaveBank(bank.id)}
                          >
                            <Save className="w-4 h-4" /> Save
                          </HapticButton>
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            )}
          </TabsContent>

          {/* Regions Tab */}
          <TabsContent value="regions" className="space-y-4">
            <HapticButton className="w-full h-12 rounded-xl font-semibold gap-2" onClick={() => openRegionDialog()}>
              <Plus className="w-4 h-4" /> Add New Region
            </HapticButton>

            {regions.length === 0 ? (
              <div className="text-center py-12 glass-card rounded-xl">
                <Globe className="w-8 h-8 mx-auto mb-2 text-muted-foreground opacity-50" />
                <p className="text-sm text-muted-foreground">No regions configured</p>
              </div>
            ) : (
              <div className="space-y-3">
                {regions.map((region) => (
                  <div key={region.id} className="glass-card rounded-2xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-xl bg-primary/10 flex items-center justify-center">
                          <Globe className="w-5 h-5 text-primary" />
                        </div>
                        <div>
                          <p className="font-semibold text-foreground text-sm">{region.name}</p>
                          <p className="text-xs text-muted-foreground">
                            Citizen ID: {region.citizen_id_min}–{region.citizen_id_max}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <HapticButton variant="ghost" size="icon" className="h-8 w-8 rounded-full" onClick={() => openRegionDialog(region)}>
                          <Edit className="w-4 h-4 text-muted-foreground" />
                        </HapticButton>
                        <HapticButton variant="ghost" size="icon" className="h-8 w-8 rounded-full" onClick={() => handleDeleteRegion(region.id)}>
                          <Trash2 className="w-4 h-4 text-destructive" />
                        </HapticButton>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 text-xs">
                      <span className={`px-2 py-1 rounded-lg flex items-center gap-1 ${region.credit_debit_enabled ? 'bg-emerald-500/10 text-emerald-600' : 'bg-muted text-muted-foreground'}`}>
                        <CreditCard className="w-3 h-3" /> Credit/Debit
                      </span>
                      <span className={`px-2 py-1 rounded-lg ${region.amex_enabled ? 'bg-emerald-500/10 text-emerald-600' : 'bg-muted text-muted-foreground'}`}>
                        AMEX
                      </span>
                      <span className={`px-2 py-1 rounded-lg ${region.stripe_enabled ? 'bg-emerald-500/10 text-emerald-600' : 'bg-muted text-muted-foreground'}`}>
                        Stripe
                      </span>
                      <span className={`px-2 py-1 rounded-lg ${region.bank_transfer_enabled ? 'bg-emerald-500/10 text-emerald-600' : 'bg-muted text-muted-foreground'}`}>
                        Bank Transfer
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </TabsContent>

          {/* Tariffs Tab */}
          <TabsContent value="tariffs" className="space-y-4">
            <div className="glass-card rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-2">
                <ArrowLeftRight className="w-5 h-5 text-primary" />
                <h3 className="font-semibold text-foreground">Club Tariffs</h3>
              </div>
              <p className="text-xs text-muted-foreground">
                Pick the club that charges the tariff, then set how much each other club has to pay.
                Example: ADB City → CC City at 25% means anyone in CC City pays 25% extra when
                sending money into ADB City. The recipient still gets the full amount.
              </p>
              <div className="space-y-2">
                <p className="text-sm font-medium text-foreground">Club charging the tariff</p>
                <Select value={tariffFrom} onValueChange={setTariffFrom}>
                  <SelectTrigger className="h-11 rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CITIES.map((c) => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-3">
              {CITIES.filter((c) => c !== tariffFrom).map((toClub) => {
                const draftKey = `${tariffFrom}->${toClub}`;
                const current = tariffRate(tariffs, tariffFrom, toClub) * 100;
                const draft = tariffDrafts[draftKey] ?? String(current);
                return (
                  <div key={toClub} className="glass-card rounded-2xl p-4 flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-foreground truncate">
                        {toClub} pays when sending to {tariffFrom}
                      </p>
                      <p className="text-xs text-muted-foreground">Current: {current}%</p>
                    </div>
                    <div className="relative w-24">
                      <Input
                        value={draft}
                        inputMode="decimal"
                        onChange={(e) =>
                          setTariffDrafts((prev) => ({ ...prev, [draftKey]: e.target.value.replace(/[^\d.]/g, '') }))
                        }
                        className="h-10 rounded-xl pr-7 text-right"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">%</span>
                    </div>
                    <HapticButton
                      size="icon"
                      className="h-10 w-10 rounded-xl"
                      disabled={savingTariff === toClub}
                      onClick={() => handleSaveTariff(toClub)}
                    >
                      <Save className="w-4 h-4" />
                    </HapticButton>
                  </div>
                );
              })}
            </div>
          </TabsContent>

          {/* Promotions Tab */}
          <TabsContent value="promotions" className="space-y-4">
            <div className="glass-card rounded-2xl p-4">
              <div className="flex items-center gap-2 mb-4">
                <Ticket className="w-5 h-5 text-primary" />
                <h3 className="font-semibold text-foreground">Promotion Code Redemptions</h3>
              </div>
              
              {promoRedemptions.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  <Gift className="w-8 h-8 mx-auto mb-2 opacity-50" />
                  <p className="text-sm">No promotion codes redeemed yet</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {promoRedemptions.map((promo) => (
                    <div key={promo.id} className="flex items-center justify-between p-3 rounded-xl bg-muted/50 border border-border/50">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-full bg-purple-500/10 flex items-center justify-center">
                          <Gift className="w-4 h-4 text-purple-500" />
                        </div>
                        <div>
                          <p className="text-sm font-mono font-semibold text-foreground">{promo.promo_code}</p>
                          <p className="text-xs text-muted-foreground">
                            {promo.redeemer_name || 'Anonymous'} • {new Date(promo.redeemed_at).toLocaleDateString()}
                          </p>
                        </div>
                      </div>
                      <span className="text-sm font-semibold text-green-600 dark:text-green-400">
                        +${(promo.bonus_amount / 1_000_000).toFixed(0)}M
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </TabsContent>

          {/* All Transactions Tab */}
          <TabsContent value="transactions" className="space-y-4">
            <div className="glass-card rounded-2xl p-4">
              <div className="flex items-center gap-2 mb-4">
                <ArrowLeftRight className="w-5 h-5 text-primary" />
                <h3 className="font-semibold text-foreground">All Transactions ({allTransactions.length})</h3>
              </div>

              <div className="relative mb-4">
                <Search className="pointer-events-none absolute z-10 left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  value={txSearch}
                  onChange={(e) => setTxSearch(e.target.value)}
                  placeholder="Search by username, type, or transaction ID..."
                  className="h-10 pl-9 rounded-xl"
                />
              </div>

              {allTransactions.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  <ArrowLeftRight className="w-8 h-8 mx-auto mb-2 opacity-50" />
                  <p className="text-sm">No transactions yet</p>
                </div>
              ) : (
                <div className="space-y-2 max-h-[600px] overflow-y-auto">
                  {allTransactions
                    .filter((t) => {
                      if (!txSearch.trim()) return true;
                      const q = txSearch.toLowerCase();
                      return (
                        (t.sender_username || '').toLowerCase().includes(q) ||
                        (t.recipient_username || '').toLowerCase().includes(q) ||
                        (t.type || '').toLowerCase().includes(q) ||
                        (t.transaction_id || '').toLowerCase().includes(q)
                      );
                    })
                    .map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-3 p-3 rounded-xl bg-muted/40 border border-border/50"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                            <ArrowLeftRight className="w-4 h-4 text-primary" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-foreground truncate">
                              {t.sender_username || '—'} <span className="text-muted-foreground">→</span> {t.recipient_username || '—'}
                            </p>
                            <p className="text-xs text-muted-foreground truncate">
                              {t.type} • {t.source} • {new Date(t.created_at).toLocaleString()}
                            </p>
                            <p className="text-[10px] font-mono text-muted-foreground/70 truncate">
                              {t.transaction_id}
                            </p>
                          </div>
                        </div>
                        <span className="text-sm font-semibold text-foreground whitespace-nowrap">
                          ${formatNumberWithCommas(String(Number(t.amount)))}
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </div>

      {/* Stock Dialog */}
      <Dialog open={stockDialogOpen} onOpenChange={setStockDialogOpen}>
        <DialogContent className="rounded-2xl max-w-sm">
          <DialogHeader>
            <DialogTitle>{editingStock ? 'Edit Stock' : 'Add New Stock'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Company Name</label>
              <Input value={stockForm.company_name} onChange={e => setStockForm(f => ({ ...f, company_name: e.target.value }))} placeholder="e.g. Apple Inc." className="h-10 rounded-xl" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Ticker Symbol</label>
              <Input value={stockForm.ticker} onChange={e => setStockForm(f => ({ ...f, ticker: e.target.value.toUpperCase() }))} placeholder="e.g. AAPL" className="h-10 rounded-xl" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Current Price ($)</label>
              <Input type="number" value={stockForm.current_price} onChange={e => setStockForm(f => ({ ...f, current_price: e.target.value }))} placeholder="150.00" className="h-10 rounded-xl" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Description (optional)</label>
              <Input value={stockForm.description} onChange={e => setStockForm(f => ({ ...f, description: e.target.value }))} placeholder="Tech company..." className="h-10 rounded-xl" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">Price Range Min</label>
                <Input type="number" value={stockForm.price_range_min} onChange={e => setStockForm(f => ({ ...f, price_range_min: e.target.value }))} className="h-10 rounded-xl" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">Price Range Max</label>
                <Input type="number" value={stockForm.price_range_max} onChange={e => setStockForm(f => ({ ...f, price_range_max: e.target.value }))} className="h-10 rounded-xl" />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground flex items-center gap-1"><Clock className="w-3 h-3" /> Scheduled Price Growth ($)</label>
              <Input type="number" value={stockForm.scheduled_price} onChange={e => setStockForm(f => ({ ...f, scheduled_price: e.target.value }))} placeholder="200.00" className="h-10 rounded-xl" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Schedule Date/Time</label>
              <Input type="datetime-local" value={stockForm.scheduled_at} onChange={e => setStockForm(f => ({ ...f, scheduled_at: e.target.value }))} className="h-10 rounded-xl" />
            </div>
            <HapticButton className="w-full h-11 rounded-xl font-semibold" onClick={handleSaveStock}>
              {editingStock ? 'Update Stock' : 'Add Stock'}
            </HapticButton>
          </div>
        </DialogContent>
      </Dialog>

      {/* Region Dialog */}
      <Dialog open={regionDialogOpen} onOpenChange={setRegionDialogOpen}>
        <DialogContent className="rounded-2xl max-w-sm">
          <DialogHeader>
            <DialogTitle>{editingRegion ? 'Edit Region' : 'Add New Region'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Region Name</label>
              <Input value={regionForm.name} onChange={e => setRegionForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. CR City" className="h-10 rounded-xl" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">Citizen ID Min</label>
                <Input type="number" value={regionForm.citizen_id_min} onChange={e => setRegionForm(f => ({ ...f, citizen_id_min: e.target.value }))} className="h-10 rounded-xl" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">Citizen ID Max</label>
                <Input type="number" value={regionForm.citizen_id_max} onChange={e => setRegionForm(f => ({ ...f, citizen_id_max: e.target.value }))} className="h-10 rounded-xl" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">Balance Min</label>
                <Input type="number" value={regionForm.balance_min} onChange={e => setRegionForm(f => ({ ...f, balance_min: e.target.value }))} className="h-10 rounded-xl" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">Balance Max</label>
                <Input type="number" value={regionForm.balance_max} onChange={e => setRegionForm(f => ({ ...f, balance_max: e.target.value }))} className="h-10 rounded-xl" />
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-xs font-medium text-muted-foreground">Payment Methods</label>
              <div className="space-y-2">
                <div className="flex items-center justify-between p-2 rounded-lg bg-muted/50">
                  <span className="text-sm text-foreground flex items-center gap-2"><CreditCard className="w-4 h-4" /> Credit/Debit</span>
                  <Switch checked={regionForm.credit_debit_enabled} onCheckedChange={v => setRegionForm(f => ({ ...f, credit_debit_enabled: v }))} />
                </div>
                <div className="flex items-center justify-between p-2 rounded-lg bg-muted/50">
                  <span className="text-sm text-foreground">AMEX Card</span>
                  <Switch checked={regionForm.amex_enabled} onCheckedChange={v => setRegionForm(f => ({ ...f, amex_enabled: v }))} />
                </div>
                <div className="flex items-center justify-between p-2 rounded-lg bg-muted/50">
                  <span className="text-sm text-foreground">Stripe</span>
                  <Switch checked={regionForm.stripe_enabled} onCheckedChange={v => setRegionForm(f => ({ ...f, stripe_enabled: v }))} />
                </div>
                <div className="flex items-center justify-between p-2 rounded-lg bg-muted/50">
                  <span className="text-sm text-foreground">Bank Transfer</span>
                  <Switch checked={regionForm.bank_transfer_enabled} onCheckedChange={v => setRegionForm(f => ({ ...f, bank_transfer_enabled: v }))} />
                </div>
              </div>
            </div>
            <HapticButton className="w-full h-11 rounded-xl font-semibold" onClick={handleSaveRegionEntry}>
              {editingRegion ? 'Update Region' : 'Add Region'}
            </HapticButton>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

const Settings2Icon = ({ className }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M20 7h-9" /><path d="M14 17H5" /><circle cx="17" cy="17" r="3" /><circle cx="7" cy="7" r="3" />
  </svg>
);

export default Admin;
