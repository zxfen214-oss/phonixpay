import {
  canFundWithinThreeHourLimit,
  CRS_FUNDING_LIMIT_CRS,
  CRS_FUNDING_WINDOW_MS,
  remainingCrsFundingLimit,
} from './crsManagement';

const cases: [string, boolean][] = [
  ['the three-hour window is exactly three hours', CRS_FUNDING_WINDOW_MS === 10_800_000],
  ['the exact 10,000,000 CRS limit is allowed', canFundWithinThreeHourLimit(9_000_000, 1_000_000)],
  ['funding above 10,000,000 CRS is blocked', !canFundWithinThreeHourLimit(9_000_000, 1_000_000.01)],
  ['a full window has no remaining capacity', remainingCrsFundingLimit(CRS_FUNDING_LIMIT_CRS) === 0],
];

for (const [description, passed] of cases) {
  if (!passed) throw new Error(`CRS funding rule failed: ${description}`);
}

console.log(`Passed ${cases.length} CRS funding rule checks.`);