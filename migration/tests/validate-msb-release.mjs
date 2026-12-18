// Reuse the isolated baseline exactly once, then add MSB and lock-race coverage.
// No connection string or hosted database is accepted by the shared runner.
process.argv.push('--msb');
await import('./validate-admin-native-release.mjs');
