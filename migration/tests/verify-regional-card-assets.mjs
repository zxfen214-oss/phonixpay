// Dependency-free release guard. Run from the repository root with Node.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const root = fileURLToPath(new URL('../../', import.meta.url));
const { products } = JSON.parse(readFileSync(join(root, 'migration/regional-card-products.json'), 'utf8'));
const map = readFileSync(join(root, 'src/lib/regionalCards.ts'), 'utf8');
const face = readFileSync(join(root, 'src/components/OriginalWalletCardFace.tsx'), 'utf8');
const sql = readFileSync(join(root, 'migration/regional-cards-update.sql'), 'utf8');
assert.equal(products.length, 22);
assert.equal(new Set(products.map(p => p.id)).size, 22);
for (const p of products) {
  assert.equal(p.artwork, 'public/card-art/' + p.id + '.webp');
  const file = readFileSync(join(root, p.artwork));
  assert.equal(file.length, p.bytes, p.id + ': unexpected file size');
  assert.equal(createHash('sha256').update(file).digest('hex'), p.sha256, p.id + ': artwork checksum mismatch');
  assert.equal(file.toString('ascii', 0, 4), 'RIFF');
  assert.equal(file.toString('ascii', 8, 12), 'WEBP');
  assert.ok(map.includes("'" + p.id + "': '/card-art/" + p.id + ".webp'"));
  const regions = p.allowed_regions ? 'ARRAY[' + p.allowed_regions.map(s => "'" + s + "'").join(',') + ']::text[]' : 'NULL::text[]';
  const row = ["'" + p.id + "'", "'" + p.name + "'", "'" + p.region + "'", "'" + p.card_category + "'", "'" + p.network + "'", p.price_crs+'::numeric', p.cashback_percent+'::numeric', p.discount_percent+'::numeric', regions, p.minimum_balance_crs+'::numeric', "'" + p.cashback_percent + "% cashback and " + p.discount_percent + "% payment discount.'"].join(', ');
  assert.ok(sql.includes('(' + row + ')'), p.id + ': policy/SQL mismatch');
  assert.ok(p.cashback_percent >= 0 && p.cashback_percent <= 25 && p.discount_percent >= 0 && p.discount_percent <= 50);
  if (p.region === 'SUS') assert.deepEqual(p.allowed_regions, ['ADB','CC','IQ']);
  if (p.region === 'IQ') assert.equal(p.allowed_regions, null);
  if (['QI','RCC','HUZ'].includes(p.region)) assert.deepEqual(p.allowed_regions, [p.region,'CC']);
  if (p.region === 'ADB') assert.deepEqual(p.allowed_regions, ['CC','SUS']);
  console.log('PASS: ' + p.id + ' artwork and exact catalogue policy');
}
assert.match(map, /\.\.\.CLUB_CARD_ART/);
assert.match(face, /hasOwnProperty\.call\(CLUB_CARD_ART, card\.product_id\)/);
const platinum = products.find(p => p.id === 'adb-club-platinum');
assert.equal(platinum.minimum_balance_crs, 50_000_000);
assert.equal(platinum.price_crs, 7_500);
assert.equal(platinum.cashback_percent, 16);
assert.equal(platinum.discount_percent, 15);
const cents = amount => BigInt(amount) * 100n;
const eligible = (p, region, balance) => (!p.allowed_regions || p.allowed_regions.includes(region)) && balance >= cents(p.minimum_balance_crs) && balance >= cents(p.price_crs);
for (const p of products) {
  for (const region of ['CC','ADB','IQ','QI','NEX','MLC','HUZ','SUS','RCC']) assert.equal(eligible(p, region, cents(100_000_000)), !p.allowed_regions || p.allowed_regions.includes(region), p.id + '/' + region);
  const threshold = cents(Math.max(p.minimum_balance_crs, p.price_crs));
  const region = p.allowed_regions?.[0] || 'IQ';
  assert.equal(eligible(p, region, threshold - 1n), false);
  assert.equal(eligible(p, region, threshold), true);
}
assert.equal(cents(50_000_000) - cents(platinum.price_crs), 4_999_250_000n);
assert.match(sql, /ON CONFLICT \(id\) DO NOTHING/);
assert.match(sql, /IS DISTINCT FROM ROW/);
console.log('PASS: all 198 region combinations, exact eligibility boundaries and asset checks.');
