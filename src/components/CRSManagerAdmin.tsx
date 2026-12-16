import { useMemo, useState } from 'react';
import { KeyRound, UserPlus, UserRoundX } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

interface ManagerProfileOption {
  id: string;
  username: string;
  club_name: string;
}

interface CRSManagerRecord {
  profile_id: string;
  username: string;
  club_name: string;
  assigned_at: string;
}

interface CRSManagerAdminProps {
  adminProfileId: string | null;
  profiles: ManagerProfileOption[];
}

export const CRSManagerAdmin = ({ adminProfileId, profiles }: CRSManagerAdminProps) => {
  const [adminPassword, setAdminPassword] = useState('');
  const [isVerified, setIsVerified] = useState(false);
  const [managers, setManagers] = useState<CRSManagerRecord[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [loading, setLoading] = useState(false);
  const [pendingRevoke, setPendingRevoke] = useState<string | null>(null);

  const assignedIds = useMemo(() => new Set(managers.map((manager) => manager.profile_id)), [managers]);
  const availableProfiles = profiles.filter((profile) => profile.id !== adminProfileId && !assignedIds.has(profile.id));

  const verifyAndLoad = async () => {
    if (!adminProfileId || !adminPassword) {
      toast.error('Enter the A3ro account password to continue');
      return;
    }
    setLoading(true);
    const { data, error } = await supabase.rpc('crs_admin_list_managers', {
      p_admin_profile_id: adminProfileId,
      p_password: adminPassword,
    });
    setLoading(false);
    if (error) {
      setIsVerified(false);
      toast.error(error.message || 'Manager controls could not be verified');
      return;
    }
    setManagers((data || []) as CRSManagerRecord[]);
    setIsVerified(true);
    toast.success('Manager controls verified');
  };

  const setManagerAccess = async (profileId: string, active: boolean) => {
    if (!adminProfileId || !adminPassword) return;
    setLoading(true);
    const { error } = await supabase.rpc('crs_set_manager', {
      p_admin_profile_id: adminProfileId,
      p_password: adminPassword,
      p_target_profile_id: profileId,
      p_active: active,
    });
    setLoading(false);
    if (error) {
      toast.error(error.message || 'Manager access could not be updated');
      return;
    }
    const { data, error: listError } = await supabase.rpc('crs_admin_list_managers', {
      p_admin_profile_id: adminProfileId,
      p_password: adminPassword,
    });
    if (listError) {
      toast.error('Access updated, but the manager list could not be refreshed');
    } else {
      setManagers((data || []) as CRSManagerRecord[]);
    }
    setSelectedProfileId('');
    setPendingRevoke(null);
    toast.success(active ? 'CRS manager access assigned' : 'CRS manager access revoked');
  };

  return (
    <div className="space-y-5">
      <section className="glass-card rounded-2xl p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-semibold text-foreground">CRS manager assignments</h2>
            <p className="text-sm text-muted-foreground mt-1">
              Assignment and revocation are restricted to A3ro’s admin profile and recorded in the CRS ledger.
            </p>
          </div>
        </div>

        {!isVerified ? (
          <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
            <Input
              type="password"
              autoComplete="current-password"
              value={adminPassword}
              onChange={(event) => setAdminPassword(event.target.value)}
              placeholder="A3ro account password"
              aria-label="A3ro account password"
              className="h-11"
            />
            <HapticButton onClick={verifyAndLoad} disabled={loading || !adminProfileId}>
              <KeyRound className="w-4 h-4" />
              {loading ? 'Verifying…' : 'Verify access'}
            </HapticButton>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
            <Select value={selectedProfileId} onValueChange={setSelectedProfileId}>
              <SelectTrigger className="h-11">
                <SelectValue placeholder="Choose an account" />
              </SelectTrigger>
              <SelectContent>
                {availableProfiles.map((profile) => (
                  <SelectItem key={profile.id} value={profile.id}>
                    @{profile.username} · {profile.club_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <HapticButton
              onClick={() => selectedProfileId && setManagerAccess(selectedProfileId, true)}
              disabled={loading || !selectedProfileId}
            >
              <UserPlus className="w-4 h-4" />
              Assign manager
            </HapticButton>
          </div>
        )}
      </section>

      {isVerified && (
        <section className="glass-card rounded-2xl p-5">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="font-semibold text-foreground">Active managers</h3>
              <p className="text-sm text-muted-foreground">{managers.length} assigned</p>
            </div>
            <HapticButton variant="ghost" onClick={verifyAndLoad} disabled={loading}>
              Refresh list
            </HapticButton>
          </div>

          {managers.length === 0 ? (
            <p className="text-sm text-muted-foreground py-5 text-center">No CRS managers have been assigned.</p>
          ) : (
            <div className="divide-y divide-border/60">
              {managers.map((manager) => (
                <div key={manager.profile_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">@{manager.username}</p>
                    <p className="text-xs text-muted-foreground">
                      {manager.club_name} · assigned {new Date(manager.assigned_at).toLocaleDateString()}
                    </p>
                  </div>
                  {pendingRevoke === manager.profile_id ? (
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">Revoke access?</span>
                      <HapticButton variant="destructive" size="sm" disabled={loading} onClick={() => setManagerAccess(manager.profile_id, false)}>
                        Confirm
                      </HapticButton>
                      <HapticButton variant="ghost" size="sm" onClick={() => setPendingRevoke(null)}>
                        Cancel
                      </HapticButton>
                    </div>
                  ) : (
                    <HapticButton variant="outline" size="sm" disabled={loading} onClick={() => setPendingRevoke(manager.profile_id)}>
                      <UserRoundX className="w-4 h-4" />
                      Revoke
                    </HapticButton>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};