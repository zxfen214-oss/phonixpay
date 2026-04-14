// Parse smart balance input like "$1T", "500B", "10M", "1.5K", "1,000,000"
export const parseSmartBalance = (input: string): number | null => {
  const cleaned = input.replace(/[$,\s]/g, '').trim();
  if (!cleaned) return null;

  // Match number + optional suffix
  const match = cleaned.match(/^(\d+(?:\.\d+)?)\s*(T|B|M|K)?$/i);
  if (!match) {
    // Try plain number
    const num = parseFloat(cleaned);
    return isNaN(num) ? null : num;
  }

  const num = parseFloat(match[1]);
  const suffix = (match[2] || '').toUpperCase();

  switch (suffix) {
    case 'T': return num * 1_000_000_000_000;
    case 'B': return num * 1_000_000_000;
    case 'M': return num * 1_000_000;
    case 'K': return num * 1_000;
    default: return num;
  }
};

// Format a number into smart display: 1.5T, 500B, 10M, etc.
export const formatSmartBalance = (value: number): string => {
  if (value >= 1_000_000_000_000) return `${(value / 1_000_000_000_000).toFixed(value % 1_000_000_000_000 === 0 ? 0 : 1)}T`;
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(value % 1_000_000_000 === 0 ? 0 : 1)}B`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value % 1_000_000 === 0 ? 0 : 1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(value % 1_000 === 0 ? 0 : 1)}K`;
  return value.toString();
};
