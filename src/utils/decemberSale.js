// December Sales: trending products with a slashed price (discount_price below
// price) are shown and tagged as December deals for the whole of December,
// Lagos time (WAT, UTC+1). Everything switches itself off on 1 January.

const WAT_OFFSET_MS = 60 * 60 * 1000;

/** The date as seen in Lagos, as a UTC Date whose getUTC* fields are Lagos fields. */
const inLagos = (now) => new Date(now.getTime() + WAT_OFFSET_MS);

/** True from 1 Dec 00:00 to 31 Dec 23:59:59 Lagos time. */
export const isDecemberSale = (now = new Date()) => inLagos(now).getUTCMonth() === 11;

/** 31 Dec 23:59:59.999 Lagos time of the current sale year. */
export const saleEndsAt = (now = new Date()) =>
  new Date(Date.UTC(inLagos(now).getUTCFullYear(), 11, 31, 23, 59, 59, 999) - WAT_OFFSET_MS);

/** Whole days, hours, minutes and seconds until the sale ends (never negative). */
export const timeLeft = (now = new Date()) => {
  const ms = isDecemberSale(now) ? Math.max(0, saleEndsAt(now).getTime() - now.getTime()) : 0;
  const s = Math.floor(ms / 1000);
  return { days: Math.floor(s / 86400), hours: Math.floor((s % 86400) / 3600), minutes: Math.floor((s % 3600) / 60), seconds: s % 60 };
};

/** Percent off, rounded; 0 when the product isn't discounted. */
export const discountPercent = (product) => {
  const price = Number(product?.price || 0);
  const discount = Number(product?.discount_price ?? product?.discountPrice ?? 0);
  return price > 0 && discount > 0 && discount < price ? Math.round(((price - discount) / price) * 100) : 0;
};

const soldOut = (product) => product?.quantity !== undefined && product?.quantity !== null && Number(product.quantity) <= 0;

/** Discounted, in-stock products, biggest saving first. */
export const decemberDeals = (products = []) =>
  (Array.isArray(products) ? products : [])
    .filter((p) => p && discountPercent(p) > 0 && !soldOut(p))
    .sort((a, b) => discountPercent(b) - discountPercent(a));

/** Largest percent off among the deals, for "Up to N% off". */
export const biggestSaving = (deals = []) => deals.reduce((max, p) => Math.max(max, discountPercent(p)), 0);
