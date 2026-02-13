// Get balance range by club name [min, max]
const getBalanceRangeByClub = (clubName: string): [number, number] => {
  const club = clubName.toLowerCase().trim();
  
  if (club === 'adb' || club === 'adb club') {
    return [999_000_000_000, 1_200_000_000_000]; // $999B to $1.2T
  }
  if (club === 'cc' || club === 'cc club') {
    return [700_000_000_000, 900_000_000_000]; // $700B to $900B
  }
  if (club === 'cv' || club === 'cv club') {
    return [500_000_000_000, 700_000_000_000]; // $500B to $700B
  }
  if (club === 'bcc' || club === 'bcc club') {
    return [80_000_000_000, 80_000_000_000]; // $80B (fixed)
  }
  if (club === 'qi' || club === 'qi club') {
    return [120_000_000_000, 120_000_000_000]; // $120B (fixed)
  }
  if (club === 'huz' || club === 'huz club' || club === 'huz city') {
    return [10_000_000, 20_000_000]; // $10M to $20M
  }
  
  return [1000, 1000]; // Default balance
};

// Get randomized balance based on club (within range)
export const getRandomizedBalance = (clubName: string): number => {
  const [min, max] = getBalanceRangeByClub(clubName);
  
  // For fixed balances (min === max), return as-is
  if (min === max) return min;
  
  // Randomize within the range
  return Math.round(min + Math.random() * (max - min));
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
