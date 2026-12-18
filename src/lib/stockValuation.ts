/** The database stores weighted average share cost at eight decimal places.
 * Round the complete position to cents, rather than treating an 8dp price as
 * invalid or rounding each share before multiplying. No Number money math. */
export function stockCostCents(average: string, shares: number): bigint | null {
  const match = average.match(/^(\d{1,22})(?:\.(\d{1,8}))?$/);
  if (!match || !Number.isSafeInteger(shares) || shares < 0) return null;
  const fraction = match[2] || '';
  const scale = 10n ** BigInt(fraction.length);
  const amount = (BigInt(match[1]) * scale + BigInt(fraction || '0')) * BigInt(shares) * 100n;
  return (amount + scale / 2n) / scale;
}
