// Field-rep referral codes for vendor signup.
// Reps share https://kudumart.com/register?type=Vendor&ref=CODE; the API
// credits the vendor to that rep (Kudumart-API docs/crm-rep-api.md).

const STORAGE_KEY = 'kuduReferralCode';

/** " rep-1042 " -> "REP-1042"; empty -> "". Matches the API's normalisation. */
export const normalizeReferralCode = (value) => String(value ?? '').trim().toUpperCase().replace(/\s+/g, '');

/**
 * The code to pre-fill: the link's `ref` wins, otherwise one remembered from an
 * earlier visit this session (e.g. the vendor opened the link, browsed, then came back).
 */
export const initialReferralCode = (params, storage) => {
  const fromLink = normalizeReferralCode(params?.get?.('ref'));
  if (fromLink) {
    try { storage?.setItem(STORAGE_KEY, fromLink); } catch { /* storage unavailable */ }
    return fromLink;
  }
  try { return normalizeReferralCode(storage?.getItem(STORAGE_KEY)); } catch { return ''; }
};

/** A referral link means the visitor is meant to sign up as a vendor. */
export const initialAccountType = (params) =>
  params?.get?.('type') === 'Vendor' || normalizeReferralCode(params?.get?.('ref')) ? 'Vendor' : 'Customer';

/** Adds `referralCode` to a signup body only for vendors who entered one. */
export const withReferralCode = (body, accountType, code) => {
  const referralCode = normalizeReferralCode(code);
  return accountType === 'Vendor' && referralCode ? { ...body, referralCode } : body;
};

export const forgetReferralCode = (storage) => {
  try { storage?.removeItem(STORAGE_KEY); } catch { /* storage unavailable */ }
};
