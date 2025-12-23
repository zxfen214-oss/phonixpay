// Get base balance by club name
const getBaseBalanceByClub = (clubName: string): number => {
  const club = clubName.toLowerCase().trim();
  
  if (club === 'adb' || club === 'adb club') {
    return 600_000_000_000; // $600B
  }
  if (club === 'cc' || club === 'cc club') {
    return 400_000_000_000; // $400B
  }
  if (club === 'cv' || club === 'cv club') {
    return 150_000_000_000; // $150B
  }
  if (club === 'bcc' || club === 'bcc club') {
    return 80_000_000_000; // $80B
  }
  if (club === 'qi' || club === 'qi club') {
    return 120_000_000_000; // $120B
  }
  
  return 1000; // Default balance
};

// Get randomized balance based on club (within ±5% of base)
export const getRandomizedBalance = (clubName: string): number => {
  const baseBalance = getBaseBalanceByClub(clubName);
  
  // For default balance, don't randomize
  if (baseBalance === 1000) return baseBalance;
  
  // Randomize within ±5% of base balance
  const variance = baseBalance * 0.05;
  const randomOffset = (Math.random() * 2 - 1) * variance;
  
  return Math.round(baseBalance + randomOffset);
};

// Format large numbers for display (e.g., 400B)
export const formatBalance = (balance: number): string => {
  if (balance >= 1_000_000_000_000) {
    return `$${(balance / 1_000_000_000_000).toFixed(1)}T`;
  }
  if (balance >= 1_000_000_000) {
    return `$${(balance / 1_000_000_000).toFixed(1)}B`;
  }
  if (balance >= 1_000_000) {
    return `$${(balance / 1_000_000).toFixed(1)}M`;
  }
  return `$${balance.toLocaleString()}`;
};
