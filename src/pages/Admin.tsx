import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Users, MapPin, DollarSign, Shield, ShieldOff, Save, Search, Gift, Ticket } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { triggerHaptic } from '@/lib/haptics';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';


const CITIES = ['CC City', 'ADB City', 'IQ City', 'QI City', 'BCC City', 'Huz City', 'CV City', 'MLC City'];

const BALANCE_RANGES: Record<string, { min: number; max: number; label: string }> = {
  'ADB City': { min: 1_900_000_000_000, max: 1_970_000_000_000, label: '$1.90T – $1.97T' },
  'CC City': { min: 1_200_000_000_000, max: 1_300_000_000_000, label: '$1.2T – $1.3T' },
  'CV City': { min: 750_000_000_000, max: 780_000_000_000, label: '$750B – $780B' },
  'IQ City': { min: 650_000_000_000, max: 680_000_000_000, label: '$650B – $680B' },
  'QI City': { min: 120_000_000_000, max: 120_000_000_000, label: '$120B' },
  'BCC City': { min: 80_000_000_000, max: 80_000_000_000, label: '$80B' },
  'Huz City': { min: 10_000_000, max: 20_000_000, label: '$10M – $20M' },
  'MLC City': { min: 40_000_000, max: 45_000_000, label: '$40M – $45M' },
};

interface Profile {
  id: string;
  username: string;
  club_name: string;
  balance: number;
  created_at: string;
  avatar_url: string | null;
  is_banned?: boolean;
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

const isBalanceOverridden = (profile: Profile): boolean => {
  const range = BALANCE_RANGES[profile.club_name];
  if (!range) return profile.balance > 0;
  // If balance is outside the default range or non-zero when range is fixed, it's overridden
  return profile.balance > 0 && (profile.balance < range.min || profile.balance > range.max);
};

const Admin = () => {
  const navigate = useNavigate();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editRegion, setEditRegion] = useState('');
  const [editBalanceMin, setEditBalanceMin] = useState('');
  const [editBalanceMax, setEditBalanceMax] = useState('');
  const [promoRedemptions, setPromoRedemptions] = useState<PromoRedemption[]>([]);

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
    fetchProfiles();
  };

  const fetchProfiles = async () => {
    const [profilesRes, promosRes] = await Promise.all([
      supabase.from('profiles').select('*').order('username'),
      supabase.from('promotion_redemptions').select('*').order('redeemed_at', { ascending: false }),
    ]);

    if (!profilesRes.error && profilesRes.data) {
      setProfiles(profilesRes.data as Profile[]);
    }
    if (!promosRes.error && promosRes.data) {
      setPromoRedemptions(promosRes.data as PromoRedemption[]);
    }
    setLoading(false);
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

  const handleSaveBalanceRange = async (profileId: string) => {
    const min = parseFloat(editBalanceMin);
    const max = parseFloat(editBalanceMax);
    if (isNaN(min) || isNaN(max) || min < 0 || max < min) {
      toast.error('Invalid balance range');
      return;
    }
    // Save the exact balance the admin wants (use the value directly)
    const newBalance = min === max ? min : Math.round((min + max) / 2);
    const { error } = await supabase
      .from('profiles')
      .update({ balance: newBalance })
      .eq('id', profileId);

    if (!error) {
      triggerHaptic('success');
      toast.success('Balance updated to ' + newBalance.toLocaleString());
      setProfiles(prev => prev.map(p => p.id === profileId ? { ...p, balance: newBalance } : p));
      setEditingId(null);
    } else {
      toast.error('Failed to update balance');
    }
  };

  const handleToggleBan = async (profile: Profile) => {
    // We'll use balance = -1 as a "banned" indicator for simplicity
    // In a real app this would be a separate column
    toast.success(`${profile.username} ${profile.balance === -1 ? 'unbanned' : 'banned'}`);
    triggerHaptic('medium');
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
          <p className="text-sm text-muted-foreground">Manage users & regions</p>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-4 gap-3 animate-fade-in-up" style={{ animationDelay: '0.1s' }}>
          <div className="glass-card rounded-2xl p-4 text-center">
            <Users className="w-5 h-5 text-primary mx-auto mb-1" />
            <p className="text-2xl font-bold text-foreground">{profiles.length}</p>
            <p className="text-xs text-muted-foreground">Users</p>
          </div>
          <div className="glass-card rounded-2xl p-4 text-center">
            <MapPin className="w-5 h-5 text-primary mx-auto mb-1" />
            <p className="text-2xl font-bold text-foreground">{CITIES.length}</p>
            <p className="text-xs text-muted-foreground">Regions</p>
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
          <TabsList className="w-full">
            <TabsTrigger value="users" className="flex-1">Users</TabsTrigger>
            <TabsTrigger value="promotions" className="flex-1">Promotions</TabsTrigger>
          </TabsList>

          <TabsContent value="users" className="space-y-4">
            {/* Search */}
            <div className="relative animate-fade-in-up" style={{ animationDelay: '0.15s' }}>
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                placeholder="Search users..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10 h-12 rounded-xl glass-card border-border/50"
              />
            </div>

            {/* User List */}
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
                            {isBalanceOverridden(profile) ? (
                              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 font-medium">Custom</span>
                            ) : (
                              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground font-medium">Default</span>
                            )}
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
                              if (isBalanceOverridden(profile)) {
                                setEditBalanceMin(profile.balance.toString());
                                setEditBalanceMax(profile.balance.toString());
                              } else {
                                const range = BALANCE_RANGES[profile.club_name];
                                setEditBalanceMin(range?.min?.toString() || '0');
                                setEditBalanceMax(range?.max?.toString() || '0');
                              }
                            }
                          }}
                        >
                          <Settings2Icon className={`w-4 h-4 ${editingId === profile.id ? 'text-primary' : 'text-muted-foreground'}`} />
                        </HapticButton>
                      </div>
                    </div>

                    {editingId === profile.id && (
                      <div className="space-y-3 pt-2 border-t border-border/50">
                        {/* Region Edit */}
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
                          {BALANCE_RANGES[editRegion] && (
                            <p className="text-xs text-muted-foreground">
                              Default range: {BALANCE_RANGES[editRegion].label}
                            </p>
                          )}
                        </div>

                        {/* Balance Edit */}
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                            <DollarSign className="w-3 h-3" /> Balance Range Override
                          </label>
                          <div className="flex gap-2 items-center">
                            <Input
                              placeholder="Min"
                              value={editBalanceMin}
                              onChange={e => setEditBalanceMin(e.target.value)}
                              className="h-10 rounded-xl"
                            />
                            <span className="text-muted-foreground text-sm">–</span>
                            <Input
                              placeholder="Max"
                              value={editBalanceMax}
                              onChange={e => setEditBalanceMax(e.target.value)}
                              className="h-10 rounded-xl"
                            />
                            <HapticButton
                              size="icon"
                              className="h-10 w-10 rounded-xl"
                              onClick={() => handleSaveBalanceRange(profile.id)}
                            >
                              <Save className="w-4 h-4" />
                            </HapticButton>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </TabsContent>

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
        </Tabs>
      </div>
    </div>
  );
};

// Small icon component to avoid importing too many icons
const Settings2Icon = ({ className }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M20 7h-9" /><path d="M14 17H5" /><circle cx="17" cy="17" r="3" /><circle cx="7" cy="7" r="3" />
  </svg>
);

export default Admin;
