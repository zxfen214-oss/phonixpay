// Get balance range by club name [min, max]
const getBalanceRangeByClub = (clubName: string): [number, number] => {
  const club = clubName.toLowerCase().trim();
  
  if (club === 'adb' || club === 'adb city') {
    return [1_900_000_000_000, 1_970_000_000_000]; // $1.90T to $1.97T
  }
  if (club === 'cc' || club === 'cc city') {
    return [1_200_000_000_000, 1_300_000_000_000]; // $1.2T to $1.3T
  }
  if (club === 'cv' || club === 'cv city') {
    return [750_000_000_000, 780_000_000_000]; // $750B to $780B
  }
  if (club === 'bcc' || club === 'bcc city') {
    return [80_000_000_000, 80_000_000_000]; // $80B (fixed)
  }
  if (club === 'iq' || club === 'iq city') {
    return [650_000_000_000, 680_000_000_000]; // $650B to $680B
  }
  if (club === 'qi' || club === 'qi city') {
    return [120_000_000_000, 120_000_000_000]; // $120B (fixed)
  }
  if (club === 'huz' || club === 'huz city') {
    return [10_000_000, 20_000_000]; // $10M to $20M
  }
  if (club === 'mlc' || club === 'mlc city') {
    return [40_000_000, 45_000_000]; // $40M to $45M
  }
  if (club === 'nmc' || club === 'nmc city') {
    return [30_000_000, 50_000_000]; // $30M to $50M
  }
  if (club === 'cr' || club === 'cr city') {
    return [55_000_000, 75_000_000]; // $55M to $75M
  }
  if (club === 'sus' || club === 'sus city') {
    return [20_000_000, 35_000_000]; // $20M to $35M
  }
  if (club === 'rlc' || club === 'rlc city') {
    return [25_000_000, 40_000_000]; // $25M to $40M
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
