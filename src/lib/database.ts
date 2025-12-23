import { supabase } from '@/integrations/supabase/client';

export interface Profile {
  id: string;
  user_id?: string;
  username: string;
  club_name: string;
  balance: number;
  passcode?: string;
  verification_method: 'faceid' | 'passcode';
  created_at: string;
  updated_at: string;
}

export interface Transaction {
  id: string;
  profile_id: string;
  type: 'sent' | 'received';
  recipient_username?: string;
  sender_username?: string;
  amount: number;
  transaction_id: string;
  created_at: string;
}

// Create or get profile by username
export async function getOrCreateProfile(
  username: string,
  clubName: string,
  password?: string
): Promise<Profile | null> {
  // First try to get existing profile
  const { data: existing } = await supabase
    .from('profiles')
    .select('*')
    .eq('username', username)
    .maybeSingle();

  if (existing) {
    return existing as Profile;
  }

  // Create new profile
  const { data: newProfile, error } = await supabase
    .from('profiles')
    .insert({
      username,
      club_name: clubName,
      balance: Math.floor(Math.random() * 50000) + 10000, // Random balance for demo
    })
    .select()
    .single();

  if (error) {
    console.error('Error creating profile:', error);
    return null;
  }

  return newProfile as Profile;
}

// Get profile by username
export async function getProfileByUsername(username: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('username', username)
    .maybeSingle();

  if (error) {
    console.error('Error fetching profile:', error);
    return null;
  }

  return data as Profile | null;
}

// Update profile
export async function updateProfile(
  profileId: string,
  updates: Partial<Pick<Profile, 'balance' | 'passcode' | 'verification_method'>>
): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .update(updates)
    .eq('id', profileId)
    .select()
    .single();

  if (error) {
    console.error('Error updating profile:', error);
    return null;
  }

  return data as Profile;
}

// Get transactions for a profile
export async function getTransactions(profileId: string): Promise<Transaction[]> {
  const { data, error } = await supabase
    .from('transactions')
    .select('*')
    .eq('profile_id', profileId)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching transactions:', error);
    return [];
  }

  return data as Transaction[];
}

// Create a transaction
export async function createTransaction(
  profileId: string,
  type: 'sent' | 'received',
  amount: number,
  recipientUsername?: string,
  senderUsername?: string
): Promise<Transaction | null> {
  const transactionId = `PX${Date.now().toString().slice(-8)}`;

  const { data, error } = await supabase
    .from('transactions')
    .insert({
      profile_id: profileId,
      type,
      amount,
      recipient_username: recipientUsername,
      sender_username: senderUsername,
      transaction_id: transactionId,
    })
    .select()
    .single();

  if (error) {
    console.error('Error creating transaction:', error);
    return null;
  }

  return data as Transaction;
}
