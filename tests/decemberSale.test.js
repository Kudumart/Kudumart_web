import test from 'node:test';
import assert from 'node:assert/strict';
import { biggestSaving, decemberDeals, discountPercent, isDecemberSale, saleEndsAt, timeLeft } from '../src/utils/decemberSale.js';

test('sale runs for December in Lagos time', () => {
  assert.equal(isDecemberSale(new Date('2026-12-21T12:00:00Z')), true);
  assert.equal(isDecemberSale(new Date('2026-11-30T22:59:00Z')), false, '23:59 WAT on 30 Nov');
  assert.equal(isDecemberSale(new Date('2026-11-30T23:00:00Z')), true, '00:00 WAT on 1 Dec');
  assert.equal(isDecemberSale(new Date('2026-12-31T22:59:59Z')), true, '23:59:59 WAT on 31 Dec');
  assert.equal(isDecemberSale(new Date('2026-12-31T23:00:00Z')), false, '00:00 WAT on 1 Jan');
});

test('sale ends at the last second of 31 Dec, Lagos time', () => {
  assert.equal(saleEndsAt(new Date('2026-12-21T12:00:00Z')).toISOString(), '2026-12-31T22:59:59.999Z');
  assert.deepEqual(timeLeft(new Date('2026-12-30T22:59:59.999Z')), { days: 1, hours: 0, minutes: 0, seconds: 0 });
  assert.deepEqual(timeLeft(new Date('2027-01-02T00:00:00Z')), { days: 0, hours: 0, minutes: 0, seconds: 0 }, 'zero outside December');
});

test('only discounted, in-stock products, biggest saving first', () => {
  const products = [
    { id: 'a', price: 10000, discount_price: 9000 },
    { id: 'b', price: 10000, discount_price: 5000 },
    { id: 'c', price: 10000, discount_price: 0 },
    { id: 'd', price: 10000, discount_price: 12000 },
    { id: 'e', price: 10000, discount_price: 2000, quantity: 0 },
    { id: 'f', price: '20000', discountPrice: '15000' },
  ];
  assert.deepEqual(decemberDeals(products).map((p) => p.id), ['b', 'f', 'a']);
  assert.equal(discountPercent(products[1]), 50);
  assert.equal(discountPercent(products[2]), 0);
  assert.equal(biggestSaving(decemberDeals(products)), 50);
  assert.deepEqual(decemberDeals(null), []);
});
