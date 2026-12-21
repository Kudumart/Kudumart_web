import test from 'node:test';
import assert from 'node:assert/strict';
import {
  forgetReferralCode,
  initialAccountType,
  initialReferralCode,
  normalizeReferralCode,
  withReferralCode,
} from '../src/utils/referral.js';

const memoryStorage = () => {
  const data = new Map();
  return { getItem: k => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: k => data.delete(k) };
};

test('normalises codes the same way as the API', () => {
  assert.equal(normalizeReferralCode(' rep-1042 '), 'REP-1042');
  assert.equal(normalizeReferralCode('rep 10 42'), 'REP1042');
  assert.equal(normalizeReferralCode(null), '');
});

test('link code wins and is remembered for the session', () => {
  const storage = memoryStorage();
  assert.equal(initialReferralCode(new URLSearchParams('ref=rep-9'), storage), 'REP-9');
  assert.equal(initialReferralCode(new URLSearchParams(''), storage), 'REP-9', 'remembered after browsing away');
  assert.equal(initialReferralCode(new URLSearchParams('ref=REP-1'), storage), 'REP-1', 'a newer link replaces it');
  forgetReferralCode(storage);
  assert.equal(initialReferralCode(new URLSearchParams(''), storage), '');
});

test('survives missing or throwing storage', () => {
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.equal(initialReferralCode(new URLSearchParams('ref=rep-2'), broken), 'REP-2');
  assert.equal(initialReferralCode(new URLSearchParams(''), broken), '');
  assert.equal(initialReferralCode(new URLSearchParams(''), undefined), '');
});

test('a referral link opens the vendor form', () => {
  assert.equal(initialAccountType(new URLSearchParams('ref=REP-1')), 'Vendor');
  assert.equal(initialAccountType(new URLSearchParams('type=Vendor')), 'Vendor');
  assert.equal(initialAccountType(new URLSearchParams('')), 'Customer');
});

test('only vendors send a referral code', () => {
  const body = { email: 'a@b.com' };
  assert.deepEqual(withReferralCode(body, 'Vendor', ' rep-1 '), { email: 'a@b.com', referralCode: 'REP-1' });
  assert.deepEqual(withReferralCode(body, 'Vendor', '  '), body);
  assert.deepEqual(withReferralCode(body, 'Customer', 'REP-1'), body);
});
