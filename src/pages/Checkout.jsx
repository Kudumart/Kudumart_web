import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Banknote, CalendarClock, CheckCircle2, Clock, CreditCard, Info, MapPin, MessageCircle, PackageCheck, Phone, ShieldCheck, Tag, Wallet, X } from 'lucide-react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { loadStripe } from '@stripe/stripe-js';
import PaystackPop from '@paystack/inline-js';
import { accountApi } from '../api/account';
import { checkoutApi } from '../api/checkout';
import AddressForm from '../components/AddressForm';
import { StripePayment } from '../components/PaymentMethods';
import { Button, EmptyState, Modal, Skeleton } from '../components/ui';
import { useApp } from '../contexts/AppContext';
import { useResource } from '../hooks/useResource';
import { availableStock, calculateNairaQuote, countryCodeForLocation, formatAddress, hasDeliveryAddress, isDropship, parseLocation, paymentMode } from '../utils/checkout';
import { imageFor, money } from '../utils/format';
import { getInstallmentModeMeta } from '../utils/installments';
import './Checkout.css';

export default function Checkout() {
  const { user, country, setCartCount, notify } = useApp();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [showAddress, setShowAddress] = useState(false);
  const [deliveryOption, setDeliveryOption] = useState('customer');
  const [paymentReady, setPaymentReady] = useState(null);
  const [preparing, setPreparing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmationError, setConfirmationError] = useState('');
  const [chargedInstallment, setChargedInstallment] = useState(null);
  const [orderSuccess, setOrderSuccess] = useState(false);
  const [messageModal, setMessageModal] = useState(false);
  const [selectedStoreVendor, setSelectedStoreVendor] = useState(null);
  const [messageText, setMessageText] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);
  const [paymentPlan, setPaymentPlan] = useState('full'); // 'full' | 'installment'
  const [acceptedInstallmentTerms, setAcceptedInstallmentTerms] = useState(false);
  const [selectedTenureId, setSelectedTenureId] = useState(null);
  const [selectedDepositPct, setSelectedDepositPct] = useState(null);
  const [installmentSuccess, setInstallmentSuccess] = useState(false);
  const [pendingPayment, setPendingPayment] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem('kuduPendingCheckout') || 'null'); }
    catch { return null; }
  });

  const installmentConfigResource = useResource(
    (signal) => checkoutApi.installmentConfig(signal),
    [],
  );

  const [applyWallet, setApplyWallet] = useState(false);
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState('');
  const walletResource = useResource(
    (signal) => (user ? accountApi.wallet(signal) : Promise.resolve(null)),
    [user?.id],
  );
  const walletData = walletResource.data?.data || walletResource.data;
  const walletBalance = Number(walletData?.balance ?? user?.wallet ?? 0);

  const pickupResource = useResource(
    (signal) => checkoutApi.pickupAddress(signal).catch(() => null),
    [],
  );
  const pickupSettings = pickupResource.data?.data || pickupResource.data || {};
  const pickupEnabled = pickupSettings.pickupEnabled !== false;
  const pickupLabel = pickupSettings.pickupLabel || 'Pick up from KuduMart';
  const pickupAddressText = pickupSettings.pickupAddress || 'Pickup details will be shared upon order confirmation.';
  const pickupNote = pickupSettings.pickupNote || '';

  const podResource = useResource(
    (signal) => checkoutApi.podSettings(signal).catch(() => null),
    [],
  );
  const podConfig = podResource.data?.data || podResource.data || { enabled: false };

  const cart = useResource(signal => user ? accountApi.cart(signal) : Promise.resolve([]), [user?.id]);
  const items = Array.isArray(cart.data) ? cart.data : cart.data?.data || [];
  const location = parseLocation(user?.location);
  const hasAddress = hasDeliveryAddress(location);
  const mode = paymentMode({ items, country: location?.country || country.name });
  const countryCode = countryCodeForLocation(location, country.code);
  const canPickup = pickupEnabled && mode === 'NGN' && !items.some(isDropship);
  const needsDelivery = deliveryOption !== 'store' || !canPickup;
  const charges = useResource(signal => user && items.length && mode === 'NGN' ? checkoutApi.charges(signal) : Promise.resolve([]), [user?.id, items.length, mode]);
  const deliveryFees = useResource(signal => user && items.length && mode === 'NGN' && needsDelivery && hasAddress ? checkoutApi.deliveryFees(countryCode, signal) : Promise.resolve(null), [user?.id, items.length, mode, needsDelivery, hasAddress, countryCode, location?.city, location?.zipCode]);
  const deliveryError = needsDelivery ? deliveryFees.error : null;
  const quoteError = charges.error || deliveryError;
  const supportPhone = items.find(i => i.product?.admin?.phoneNumber)?.product?.admin?.phoneNumber || '+2348133059324';
  const supportPhoneDisplay = supportPhone.replace(/^(\+234|0)(\d{3})(\d{3})(\d{4})$/, '+234 $2 $3 $4');
  // Group cart items by store / vendor so multi-vendor carts are cleanly separated
  const storeVendors = useMemo(() => {
    const map = new Map();
    for (const item of items) {
      const vendor = item.product?.vendor;
      const vendorId = vendor?.id || item.product?.vendorId;
      const storeName = item.product?.store?.name || [vendor?.firstName, vendor?.lastName].filter(Boolean).join(' ') || 'the seller';
      const storeId = item.product?.store?.id || vendorId || item.id;
      if (!map.has(storeId)) {
        map.set(storeId, {
          storeId,
          storeName,
          vendorId,
          productId: item.productId || item.product?.id,
          productNames: [item.product?.name].filter(Boolean),
          items: [item]
        });
      } else {
        const entry = map.get(storeId);
        entry.items.push(item);
        if (item.product?.name && !entry.productNames.includes(item.product.name)) {
          entry.productNames.push(item.product.name);
        }
      }
    }
    return Array.from(map.values());
  }, [items]);

  // Identify if a specific store is mentioned in the delivery/rate error (e.g. "${store.name} does not have a delivery rate for...")
  const troubledStore = useMemo(() => {
    if (!quoteError?.message) return null;
    const msg = quoteError.message.toLowerCase();
    return storeVendors.find(sv =>
      (sv.storeName && msg.includes(sv.storeName.toLowerCase())) ||
      sv.items.some(item => item.product?.name && msg.includes(item.product.name.toLowerCase()))
    ) || null;
  }, [quoteError, storeVendors]);

  const activeStoreVendor = selectedStoreVendor || troubledStore || storeVendors[0];
  const sellerStoreName = activeStoreVendor?.storeName || 'the seller';
  const sellerVendorId = activeStoreVendor?.vendorId;
  const sellerProductId = activeStoreVendor?.productId;

  const openMessageModalForStore = (sv) => {
    const target = sv || troubledStore || storeVendors[0];
    if (!target) return;
    setSelectedStoreVendor(target);
    const productList = target.productNames?.length ? `"${target.productNames.join(', ')}"` : 'items in my cart';
    setMessageText(`Hi ${target.storeName}, I'd like to order ${productList}, but delivery to ${location?.city || 'my location'} is unavailable. Could you provide a delivery rate?`);
    setMessageModal(true);
  };

  const handleSendMessage = async (event) => {
    event.preventDefault();
    if (!sellerVendorId || !messageText.trim()) return;
    setSendingMessage(true);
    try {
      await accountApi.sendMessage({
        productId: sellerProductId,
        receiverId: sellerVendorId,
        content: messageText.trim()
      });
      notify(`Message sent to ${sellerStoreName}. Their reply will appear in your messages.`, 'success');
      setMessageText('');
      setMessageModal(false);
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setSendingMessage(false);
    }
  };
  const chargeQuote = useMemo(() => {
    if (mode !== 'NGN' || charges.error) return null;
    try { return calculateNairaQuote(items, Array.isArray(charges.data) ? charges.data : charges.data?.data || [], 0); }
    catch { return null; }
  }, [mode, items, charges.data, charges.error]);
  const quote = useMemo(() => {
    if (mode !== 'NGN' || quoteError || (needsDelivery && !hasAddress)) return null;
    try {
      return calculateNairaQuote(items, Array.isArray(charges.data) ? charges.data : charges.data?.data || [], needsDelivery ? Number(deliveryFees.data?.totalDeliveryFee || 0) : 0);
    } catch { return null; }
  }, [mode, items, charges.data, deliveryFees.data, needsDelivery, hasAddress, quoteError]);
  const couponDiscount = mode === 'NGN' && appliedCoupon ? Math.min(Number(appliedCoupon.discountAmount || 0), Number(quote?.total ?? chargeQuote?.subtotal ?? 0)) : 0;
  const discountedTotal = quote ? Math.max(0, Math.round((quote.total - couponDiscount) * 100) / 100) : 0;

  const handleApplyCoupon = async (event) => {
    event?.preventDefault?.();
    const code = couponInput.trim().toUpperCase();
    if (!code) {
      setCouponError('Please enter a coupon code.');
      return;
    }
    setCouponLoading(true);
    setCouponError('');
    try {
      const res = await checkoutApi.validateCoupon(code);
      const data = res?.data || res;
      setAppliedCoupon(data);
      setCouponInput(data.code || code);
      notify(`Coupon ${data.code || code} applied! You saved ${money(data.discountAmount)}.`, 'success');
    } catch (error) {
      setAppliedCoupon(null);
      setCouponError(error.message || 'Invalid coupon code.');
    } finally {
      setCouponLoading(false);
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponInput('');
    setCouponError('');
  };
  const stockIssues = items.filter(item => {
    const stock = availableStock(item);
    return stock !== null && Number(item.quantity) > stock;
  });
  const addressText = needsDelivery
    ? formatAddress(location)
    : pickupSettings.pickupAddress
      ? `Pickup: ${pickupSettings.pickupAddress}`
      : 'Pickup at Kudumart Store';
  const canPay = Boolean(user && items.length && (hasAddress || (!needsDelivery && canPickup)) && !stockIssues.length && !cart.loading && !cart.error && !pendingPayment && (mode !== 'NGN' || (!charges.loading && (!needsDelivery || !deliveryFees.loading) && !charges.error && (!needsDelivery || !deliveryFees.error) && quote?.total > 0)));

  const instConfig = installmentConfigResource.data?.data || installmentConfigResource.data;
  const instMeta = useMemo(() => getInstallmentModeMeta(instConfig), [instConfig]);
  const isInstallmentEligible = Boolean(
    mode === 'NGN' &&
    instConfig &&
    instConfig.system_mode &&
    instConfig.system_mode !== 'disabled' &&
    items.length === 1 &&
    quote?.total >= Number(instConfig.min_order_amount ?? 25000) &&
    quote?.total <= Number(instConfig.max_order_amount ?? 2000000)
  );

  const activeTenures = useMemo(() => {
    return (instConfig?.allowed_tenures || []).filter((t) => t.is_active !== false);
  }, [instConfig]);

  const activeTenure = activeTenures.find((t) => t.id === selectedTenureId) || activeTenures[0];
  const effectiveDepositPct = selectedDepositPct || instConfig?.min_deposit_percentage || 25;

  const installmentBreakdown = useMemo(() => {
    if (!quote?.total || !activeTenure) return null;
    const total = quote.total;
    const deposit = Math.round((total * (effectiveDepositPct / 100)) * 100) / 100;
    const remaining = Math.round((total - deposit) * 100) / 100;
    const subCount = Math.max(1, activeTenure.installments - 1);
    const subAmount = Math.round((remaining / subCount) * 100) / 100;
    return {
      deposit,
      remaining,
      subCount,
      subAmount,
      tenure: activeTenure,
      total,
    };
  }, [quote?.total, activeTenure, effectiveDepositPct]);

  const completeOrder = async payment => {
    if (!payment || confirming) return;
    const pending = typeof payment === 'string' ? { refId: payment, mode, shippingAddress: addressText, shippingAddressZipCode: location?.zipCode, deliveryMethod: needsDelivery ? 'delivery' : 'pickup' } : payment;
    if (!pending.refId) return;
    sessionStorage.setItem('kuduPendingCheckout', JSON.stringify(pending));
    setPendingPayment(pending);
    setConfirming(true);
    setConfirmationError('');
    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          if (pending.mode === 'NGN') await checkoutApi.confirmNaira(pending);
          else await checkoutApi.confirmDollar(pending);
          break;
        } catch (error) {
          const referenceNotFound = pending.mode === 'NGN' && /transaction reference not found/i.test(error.message);
          if (!referenceNotFound || attempt === 2) throw error;
          await new Promise(resolve => setTimeout(resolve, (attempt + 1) * 2000));
        }
      }
      sessionStorage.removeItem('kuduPendingCheckout');
      setPendingPayment(null);
      setCartCount(0);
      setOrderSuccess(true);
    } catch (error) {
      setConfirmationError(`We could not verify payment reference ${pending.refId}: ${error.message}. Do not pay again. Retry verification or contact support with this reference.`);
    } finally { setConfirming(false); }
  };

  useEffect(() => {
    if (searchParams.get('stripe_return') !== '1' || !searchParams.get('payment_intent_client_secret') || !import.meta.env.VITE_STRIPE_PUBLIC_KEY) return;
    let active = true;
    loadStripe(import.meta.env.VITE_STRIPE_PUBLIC_KEY).then(async stripe => {
      if (!active || !stripe) return;
      const result = await stripe.retrievePaymentIntent(searchParams.get('payment_intent_client_secret'));
      if (!active) return;
      if (result.paymentIntent?.status === 'succeeded') await completeOrder(result.paymentIntent.id);
      else setConfirmationError(result.error?.message || `Payment status: ${result.paymentIntent?.status || 'unknown'}`);
      setSearchParams({}, { replace: true });
    });
    return () => { active = false; };
  }, []);

  const startNaira = async () => {
    if (!canPay) return;
    setPreparing(true);
    setConfirmationError('');
    try {
      const method = needsDelivery ? 'delivery' : 'pickup';
      const couponCode = appliedCoupon?.code || '';
      const prepared = await checkoutApi.prepareNaira(method, undefined, applyWallet, couponCode);
      const isPureWallet = prepared?.paidWithWallet || prepared?.data?.paidWithWallet;
      const refId = prepared?.refId || prepared?.data?.refId;
      const pending = {
        refId,
        mode: 'NGN',
        shippingAddress: addressText,
        shippingAddressZipCode: location?.zipCode,
        deliveryMethod: method,
        useWallet: applyWallet,
        ...(couponCode ? { couponCode } : {}),
      };

      if (isPureWallet && refId) {
        // 100% paid from customer wallet balance!
        await completeOrder(pending);
        return;
      }

      const accessCode = prepared?.paystackDetails?.access_code || prepared?.data?.paystackDetails?.access_code;
      if (!refId || !accessCode) throw new Error('Paystack did not return a secure payment session.');
      sessionStorage.setItem('kuduPendingCheckout', JSON.stringify(pending));
      const paystack = new PaystackPop();
      paystack.resumeTransaction(accessCode, {
        onLoad: () => setPreparing(false),
        onSuccess: (result) => completeOrder({ ...pending, refId: result?.reference || pending.refId }),
        onCancel: () => { sessionStorage.removeItem('kuduPendingCheckout'); setPreparing(false); },
        onError: (error) => { sessionStorage.removeItem('kuduPendingCheckout'); setConfirmationError(error?.message || 'Paystack could not open the payment session.'); setPreparing(false); },
      });
    } catch (error) {
      setConfirmationError(error.message);
      setPreparing(false);
    }
  };

  const podStatus = useMemo(() => {
    const hasDropshipItem = items.some((i) => isDropship(i.product));
    const podFee = Number(podConfig?.podFee || 0);
    const baseTotal = quote
      ? discountedTotal
      : chargeQuote
        ? Math.max(0, Number(chargeQuote.subtotal || 0) + Number(chargeQuote.charges || 0) - couponDiscount)
        : 0;
    const podTotal = baseTotal + podFee;
    const allowedStates = Array.isArray(podConfig?.allowedStates) ? podConfig.allowedStates : [];
    const customerState = String(location?.state || '').trim().toLowerCase();
    const stateOk =
      !needsDelivery ||
      allowedStates.length === 0 ||
      (customerState &&
        allowedStates.some((s) => {
          const t = String(s || '').trim().toLowerCase();
          return t && (customerState === t || customerState.includes(t) || t.includes(customerState));
        }));
    let reason = '';
    if (!podConfig?.enabled) reason = 'Currently unavailable';
    else if (podConfig.excludeDropship && hasDropshipItem) reason = 'Not available for international/dropship items';
    else if (Number(podConfig.maxOrderAmount) > 0 && podTotal > Number(podConfig.maxOrderAmount)) reason = `Orders up to ${money(podConfig.maxOrderAmount)} only`;
    else if (!stateOk) reason = `Available in ${allowedStates.join(', ')}`;
    return {
      eligible: Boolean(mode === 'NGN' && podConfig?.enabled && !reason && baseTotal > 0),
      reason,
      podFee,
      podTotal,
      baseTotal,
    };
  }, [items, podConfig, quote, chargeQuote, location?.state, needsDelivery, mode]);

  const canPlacePod = Boolean(
    podStatus.eligible &&
      !stockIssues.length &&
      (!needsDelivery || hasAddress) &&
      !preparing &&
      !confirming,
  );

  const startPayOnDelivery = async () => {
    if (!canPlacePod) return;
    setPreparing(true);
    setConfirmationError('');
    try {
      await checkoutApi.placePayOnDelivery({
        shippingAddress: addressText,
        deliveryOption: needsDelivery ? 'customer' : 'store',
        deliveryFee: needsDelivery && quote ? Number(quote.delivery || 0) : 0,
        productCharges: Number(quote?.charges ?? chargeQuote?.charges ?? 0),
        ...(appliedCoupon?.code ? { couponCode: appliedCoupon.code } : {}),
      });
      setCartCount(0);
      setOrderSuccess(true);
    } catch (error) {
      setConfirmationError(error.message || 'Could not place Pay on Delivery order.');
    } finally {
      setPreparing(false);
    }
  };

  const startInstallment = async () => {
    if (!canPay || !activeTenure || !items.length || !installmentBreakdown) return;
    setPreparing(true);
    setConfirmationError('');
    try {
      const firstItem = items[0];
      const method = needsDelivery ? 'delivery' : 'pickup';
      const payload = {
        productId: firstItem.productId || firstItem.product?.id,
        quantity: firstItem.quantity,
        tenureId: activeTenure.id,
        depositPercentage: effectiveDepositPct,
        shippingAddress: addressText,
        deliveryMethod: method,
        deliveryFee: needsDelivery ? Number(deliveryFees.data?.totalDeliveryFee || 0) : 0,
        useWallet: applyWallet,
      };

      const prepared = await checkoutApi.prepareInstallment(payload);
      const info = prepared?.data || prepared;
      const isPureWallet = info?.paidWithWallet;
      const refId = info?.refId;

      if (isPureWallet && refId) {
        // Initial deposit paid entirely with wallet balance!
        setConfirming(true);
        await checkoutApi.confirmInstallment({
          ...payload,
          refId,
          useWallet: true,
        });
        setCartCount(0);
        setInstallmentSuccess(true);
        return;
      }

      const accessCode = info?.paystackDetails?.access_code || info?.paystackDetails?.data?.access_code;
      if (!accessCode || !refId) throw new Error('Payment provider did not return a valid checkout session.');

      const paystack = new PaystackPop();
      paystack.resumeTransaction(accessCode, {
        onLoad: () => setPreparing(false),
        onSuccess: async (result) => {
          try {
            setConfirming(true);
            const confirmedRef = result?.reference || refId;
            await checkoutApi.confirmInstallment({
              ...payload,
              refId: confirmedRef,
              useWallet: applyWallet,
            });
            setCartCount(0);
            setInstallmentSuccess(true);
            setChargedInstallment(null);
          } catch (err) {
            const confirmedRef = result?.reference || refId;
            setChargedInstallment({ payload, refId: confirmedRef });
            setConfirmationError(`Deposit was charged (${confirmedRef}), but layaway plan recording encountered an error: ${err.message}. Click "Complete Reservation" below to complete without paying again, or contact support.`);
          } finally {
            setConfirming(false);
          }
        },
        onCancel: () => setPreparing(false),
        onError: (err) => {
          setConfirmationError(err?.message || 'Payment provider encountered an error.');
          setPreparing(false);
        },
      });
    } catch (err) {
      setConfirmationError(err.message);
      setPreparing(false);
    }
  };

  const startDollar = async () => {
    if (!canPay) return;
    setPreparing(true);
    setConfirmationError('');
    try {
      const prepared = await checkoutApi.prepareDollar(addressText);
      if (!prepared?.clientSecret || !Number.isFinite(Number(prepared.totalAmount)) || Number(prepared.totalAmount) <= 0) throw new Error('The payment quote was incomplete.');
      setPaymentReady(prepared);
    } catch (error) { setConfirmationError(error.message); }
    finally { setPreparing(false); }
  };

  useEffect(() => {
    if (mode === 'NGN' || !user || !items.length || (needsDelivery && !hasAddress) || stockIssues.length > 0 || paymentReady) return;
    let active = true;
    setPreparing(true);
    setConfirmationError('');
    checkoutApi.prepareDollar(addressText)
      .then(prepared => {
        if (!active) return;
        if (!prepared?.clientSecret || !Number.isFinite(Number(prepared.totalAmount)) || Number(prepared.totalAmount) <= 0) {
          throw new Error('The payment quote was incomplete.');
        }
        setPaymentReady(prepared);
      })
      .catch(err => {
        if (!active) return;
        setConfirmationError(err.message || 'Failed to calculate payment quote.');
      })
      .finally(() => {
        if (active) setPreparing(false);
      });
    return () => { active = false; };
  }, [mode, user?.id, items.length, hasAddress, needsDelivery, addressText, stockIssues.length, paymentReady]);

  if (!user) return <Navigate to="/login" replace state={{ from: '/checkout' }}/>;
  return <div className="container checkout-page">
    <Link to="/cart" className="back-link"><ArrowLeft size={16}/> Back to cart</Link>
    <div className="page-intro"><span className="eyebrow">THE FINAL DETAILS</span><h1>Checkout, made simple.</h1><p>Review everything before you place your order.</p></div>
    {cart.loading ? <Skeleton className="cart-skeleton"/> : cart.error ? <EmptyState title="We couldn’t load your cart" description={cart.error.message}/> : !items.length ? <EmptyState title="Your cart is empty" description="Find something you love before checking out." action={<Link to="/catalog"><Button>Explore products</Button></Link>}/> :
      <div className="checkout-layout"><div className="checkout-main">
        <section className="checkout-panel">
          <div className="checkout-panel__heading"><div className="checkout-step">1</div><div><h2>Delivery details</h2><p>Where should your order go?</p></div></div>
          {hasAddress ? <div className="delivery-options"><label className={needsDelivery ? 'selected' : ''}><input type="radio" name="delivery" checked={needsDelivery} onChange={() => { setDeliveryOption('customer'); setPaymentReady(null); }}/><MapPin size={20}/><span><strong>Deliver to my address</strong><small>{formatAddress(location)}</small></span></label></div> : <div className="checkout-address-empty"><span className="checkout-address-empty__icon"><MapPin size={24}/></span><div><h3>No delivery address yet</h3><p>Add your street, city, and postal code to calculate delivery and continue to payment.</p></div><Button type="button" onClick={() => setShowAddress(true)}>Add address</Button></div>}
          {canPickup && <div className="delivery-options"><label className={!needsDelivery ? 'selected' : ''}><input type="radio" name="delivery" checked={!needsDelivery} onChange={() => { setDeliveryOption('store'); setPaymentReady(null); }}/><PackageCheck size={20}/><span><strong>{pickupLabel}</strong><small>{pickupAddressText}{pickupNote ? ` · ${pickupNote}` : ''}</small></span></label></div>}
          {hasAddress && <Button variant="outline" size="sm" onClick={() => setShowAddress(true)}>Change address</Button>}
        </section>
        <section className="checkout-panel">
          <div className="checkout-panel__heading"><div className="checkout-step">2</div><div><h2>Payment</h2><p>Protected payment, with your details reviewed first.</p></div></div>
          {stockIssues.length > 0 && <div className="form-alert" role="alert">Some items are no longer available in the requested quantity. <Link to="/cart">Update your cart</Link> before paying.</div>}
          {mode === 'NGN' && (hasAddress || !needsDelivery) && !quote && !charges.loading && !deliveryFees.loading && !(deliveryError && podStatus.eligible) && <div className="form-alert" role="alert">We couldn’t calculate a valid total. Review your cart before paying.</div>}
          {pendingPayment ? <div className="checkout-warning"><strong>Payment verification pending</strong><p>{confirmationError || `Checking reference ${pendingPayment.refId} with the payment provider. Do not pay again.`}</p><Button variant="outline" loading={confirming} onClick={() => completeOrder(pendingPayment)}>Retry verification</Button></div>
            : needsDelivery && !hasAddress ? <div className="checkout-warning"><MapPin size={20}/><div><strong>Add a delivery address to continue</strong><p>We’ll show the final delivery cost and unlock payment once your address is saved.</p></div></div>
            : mode === 'NGN' ? quoteError ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {deliveryError && podStatus.eligible && (
                  <div style={{ background: '#f8fafc', border: '2px solid #0f172a', borderRadius: '10px', padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '15px', color: '#0f172a' }}>
                      <Banknote size={18} color="#16a34a" /> Pay on Delivery Available
                    </div>
                    <div style={{ fontSize: '13px', color: '#334155', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Items + product charges:</span>
                        <strong>{money(podStatus.baseTotal)}</strong>
                      </div>
                      {podStatus.podFee > 0 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span>Pay on Delivery handling fee:</span>
                          <strong>{money(podStatus.podFee)}</strong>
                        </div>
                      )}
                      <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '6px', borderTop: '1px solid #e2e8f0' }}>
                        <strong style={{ color: '#0f172a' }}>Payable on delivery:</strong>
                        <strong style={{ color: '#0f172a', fontSize: '15px' }}>{money(podStatus.podTotal)} + delivery</strong>
                      </div>
                    </div>
                    <p style={{ margin: 0, fontSize: '12px', color: '#475569', lineHeight: 1.45 }}>
                      {podConfig?.note || 'Pay in cash or via POS transfer when your order arrives.'} Because this seller has not set an automated rate for {location?.city || 'your area'}, the delivery fee will be confirmed before dispatch.
                    </p>
                    <Button
                      className="checkout-pay-button"
                      type="button"
                      icon={Banknote}
                      onClick={startPayOnDelivery}
                      disabled={!canPlacePod}
                      loading={preparing}
                    >
                      Place Pay on Delivery Order ({money(podStatus.podTotal)})
                    </Button>
                  </div>
                )}
                <div className="checkout-warning"><div><strong>{deliveryError ? 'Online checkout needs a delivery rate for this address' : 'We couldn’t verify the current product charges'}</strong><p>{(quoteError.message || 'Please try again before continuing to payment.').replace(/contact the seller\.?/i, 'choose contact options.')}</p><div className="checkout-warning__actions">{deliveryError && canPickup && <Button variant="outline" size="sm" onClick={() => { setDeliveryOption('store'); setPaymentReady(null); }}>Use pickup instead</Button>}{activeStoreVendor?.vendorId && <Button variant="outline" size="sm" icon={MessageCircle} onClick={() => openMessageModalForStore(troubledStore || activeStoreVendor)}>Message {troubledStore ? troubledStore.storeName : 'seller'}</Button>}<a className="button button--outline button--sm checkout-support-btn" href={`tel:${supportPhone}`}><Phone size={14}/> Contact support ({supportPhoneDisplay})</a></div></div></div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {(() => {
                  const hasDropshipItem = items.some((i) => isDropship(i.product));
                  const podFeeVal = Number(podConfig?.podFee || 0);
                  const podTotal = discountedTotal + podFeeVal;
                  const allowedStates = Array.isArray(podConfig?.allowedStates) ? podConfig.allowedStates : [];
                  const customerState = String(location?.state || '').trim().toLowerCase();
                  const stateOk =
                    !needsDelivery ||
                    allowedStates.length === 0 ||
                    (customerState &&
                      allowedStates.some((s) => {
                        const t = String(s || '').trim().toLowerCase();
                        return t && (customerState === t || customerState.includes(t) || t.includes(customerState));
                      }));
                  let podReason = '';
                  if (!podConfig?.enabled) podReason = 'Currently unavailable';
                  else if (podConfig.excludeDropship && hasDropshipItem) podReason = 'Not available for international/dropship items';
                  else if (Number(podConfig.maxOrderAmount) > 0 && podTotal > Number(podConfig.maxOrderAmount)) podReason = `Orders up to ${money(podConfig.maxOrderAmount)} only`;
                  else if (!stateOk) podReason = `Available in ${allowedStates.join(', ')}`;
                  const podEligible = Boolean(podConfig?.enabled && !podReason);
                  const showOptions = isInstallmentEligible || podConfig?.enabled;

                  if (!showOptions) return null;
                  return (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}>
                      <div
                        onClick={() => setPaymentPlan('full')}
                        style={{
                          padding: '14px',
                          borderRadius: '10px',
                          border: paymentPlan === 'full' ? '2px solid #0f172a' : '1px solid #cbd5e1',
                          background: paymentPlan === 'full' ? '#f8fafc' : '#fff',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        <div style={{ fontWeight: 600, fontSize: '14px', color: '#0f172a', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <CreditCard size={15} /> Pay Online
                        </div>
                        <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                          Pay {money(discountedTotal)} now via Card / Wallet
                        </div>
                      </div>

                      {podConfig?.enabled && (
                        <div
                          onClick={() => { if (podEligible) setPaymentPlan('pod'); }}
                          style={{
                            padding: '14px',
                            borderRadius: '10px',
                            border: paymentPlan === 'pod' && podEligible ? '2px solid #0f172a' : '1px solid #cbd5e1',
                            background: paymentPlan === 'pod' && podEligible ? '#f8fafc' : '#fff',
                            opacity: podEligible ? 1 : 0.55,
                            cursor: podEligible ? 'pointer' : 'not-allowed',
                            transition: 'all 0.15s ease',
                          }}
                        >
                          <div style={{ fontWeight: 600, fontSize: '14px', color: '#0f172a', display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <Banknote size={16} color="#16a34a" /> {needsDelivery ? 'Pay on Delivery' : 'Pay on Pickup'}
                          </div>
                          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                            {podEligible
                              ? needsDelivery
                                ? `Pay ${money(podTotal)} on delivery`
                                : `Pay ${money(podTotal)} at pickup`
                              : podReason}
                          </div>
                        </div>
                      )}

                      {isInstallmentEligible && (
                        <div
                          onClick={() => setPaymentPlan('installment')}
                          style={{
                            padding: '14px',
                            borderRadius: '10px',
                            border: paymentPlan === 'installment' ? '2px solid #0f172a' : '1px solid #cbd5e1',
                            background: paymentPlan === 'installment' ? '#f8fafc' : '#fff',
                            cursor: 'pointer',
                            transition: 'all 0.15s ease',
                          }}
                        >
                          <div style={{ fontWeight: 600, fontSize: '14px', color: '#0f172a', display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <CalendarClock size={16} color="#e11d48" /> {instMeta.checkoutOptionTitle}
                          </div>
                          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                            {instMeta.checkoutOptionDesc}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* KuduMart Wallet Balance Toggle */}
                {mode === 'NGN' && walletBalance > 0 && paymentPlan !== 'pod' && (
                  <div
                    style={{
                      background: '#f8fafc',
                      border: '1.5px solid #cbd5e1',
                      borderRadius: '10px',
                      padding: '12px 16px',
                      marginBottom: '16px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '10px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <Wallet size={20} color="#0f172a" />
                      <div>
                        <strong style={{ fontSize: '13px', color: '#0f172a', display: 'block' }}>
                          Apply KuduMart Wallet Balance
                        </strong>
                        <span style={{ fontSize: '12px', color: '#64748b' }}>
                          Available: <strong>{money(walletBalance)}</strong>
                        </span>
                      </div>
                    </div>
                    <label style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', gap: '8px' }}>
                      <input
                        type="checkbox"
                        checked={applyWallet}
                        onChange={(e) => setApplyWallet(e.target.checked)}
                        style={{ width: '18px', height: '18px', accentColor: '#0f172a', cursor: 'pointer' }}
                      />
                      <span style={{ fontSize: '13px', fontWeight: 600, color: '#0f172a' }}>Apply Balance</span>
                    </label>
                  </div>
                )}

                {paymentPlan === 'pod' && podStatus.eligible ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Order subtotal + delivery:</span>
                        <strong>{money(quote.total)}</strong>
                      </div>
                      {podStatus.podFee > 0 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span>Pay on Delivery handling fee:</span>
                          <strong>{money(podStatus.podFee)}</strong>
                        </div>
                      )}
                      <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '6px', borderTop: '1px solid #e2e8f0' }}>
                        <strong style={{ color: '#0f172a' }}>{needsDelivery ? 'Total payable on delivery:' : 'Total payable at pickup:'}</strong>
                        <strong style={{ color: '#0f172a', fontSize: '15px' }}>{money(podStatus.podTotal)}</strong>
                      </div>
                      <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#475569', lineHeight: 1.45 }}>
                        {podConfig?.note || 'Pay in cash or via POS transfer when your order arrives or at pickup.'}
                      </p>
                    </div>
                    <Button
                      className="checkout-pay-button"
                      type="button"
                      icon={Banknote}
                      onClick={startPayOnDelivery}
                      disabled={!canPlacePod}
                      loading={preparing}
                    >
                      {needsDelivery
                        ? `Place Pay on Delivery Order (${money(podStatus.podTotal)})`
                        : `Place Pay on Pickup Order (${money(podStatus.podTotal)})`}
                    </Button>
                  </div>
                ) : isInstallmentEligible && paymentPlan === 'installment' && installmentBreakdown ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', background: '#f8fafc', padding: '16px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                    <div>
                      <span style={{ fontSize: '12px', fontWeight: 600, color: '#334155', display: 'block', marginBottom: '8px' }}>
                        Payment Duration
                      </span>
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        {activeTenures.map((tenure) => (
                          <button
                            key={tenure.id}
                            type="button"
                            onClick={() => setSelectedTenureId(tenure.id)}
                            style={{
                              padding: '6px 14px',
                              borderRadius: '6px',
                              fontSize: '13px',
                              fontWeight: 500,
                              border: activeTenure?.id === tenure.id ? '2px solid #0f172a' : '1px solid #cbd5e1',
                              background: activeTenure?.id === tenure.id ? '#0f172a' : '#fff',
                              color: activeTenure?.id === tenure.id ? '#fff' : '#334155',
                              cursor: 'pointer',
                            }}
                          >
                            {tenure.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <span style={{ fontSize: '12px', fontWeight: 600, color: '#334155', display: 'block', marginBottom: '8px' }}>
                        Initial Deposit Down
                      </span>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        {[instConfig.min_deposit_percentage, 35, 50]
                          .filter((v, i, a) => a.indexOf(v) === i && v >= instConfig.min_deposit_percentage)
                          .map((pct) => (
                            <button
                              key={pct}
                              type="button"
                              onClick={() => setSelectedDepositPct(pct)}
                              style={{
                                padding: '6px 14px',
                                borderRadius: '6px',
                                fontSize: '13px',
                                fontWeight: 500,
                                border: effectiveDepositPct === pct ? '2px solid #0f172a' : '1px solid #cbd5e1',
                                background: effectiveDepositPct === pct ? '#0f172a' : '#fff',
                                color: effectiveDepositPct === pct ? '#fff' : '#334155',
                                cursor: 'pointer',
                              }}
                            >
                              {pct}% ({money(Math.round(quote.total * (pct / 100)))})
                            </button>
                          ))}
                      </div>
                    </div>

                    {(() => {
                      const depositVal = installmentBreakdown.deposit;
                      const walletUsedInst = applyWallet && walletBalance > 0 ? Math.min(walletBalance, depositVal) : 0;
                      const instDue = Math.max(0, Math.round((depositVal - walletUsedInst) * 100) / 100);
                      return (
                        <>
                          <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                              <span>Deposit required:</span>
                              <strong>{money(depositVal)}</strong>
                            </div>
                            {walletUsedInst > 0 && (
                              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#16a34a' }}>
                                <span>Wallet balance applied:</span>
                                <strong>-{money(walletUsedInst)}</strong>
                              </div>
                            )}
                            <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '4px', borderTop: '1px solid #f1f5f9' }}>
                              <strong style={{ color: '#0f172a' }}>Amount due today:</strong>
                              <strong style={{ color: '#0f172a', fontSize: '15px' }}>{money(instDue)}</strong>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#64748b' }}>
                              <span>Remaining ({installmentBreakdown.subCount} payments of {money(installmentBreakdown.subAmount)}):</span>
                              <span>{money(installmentBreakdown.remaining)}</span>
                            </div>
                            <div style={{ marginTop: '4px', paddingTop: '6px', borderTop: '1px solid #f1f5f9', fontSize: '11px', color: '#64748b', lineHeight: 1.4 }}>
                              {instMeta.holdingNote}
                            </div>
                          </div>

                          <label
                            style={{
                              display: 'flex',
                              alignItems: 'flex-start',
                              gap: '10px',
                              padding: '10px 12px',
                              background: '#f8fafc',
                              border: '1px solid #e2e8f0',
                              borderRadius: '8px',
                              fontSize: '12.5px',
                              color: '#334155',
                              lineHeight: 1.45,
                              cursor: 'pointer',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={acceptedInstallmentTerms}
                              onChange={(e) => setAcceptedInstallmentTerms(e.target.checked)}
                              style={{ marginTop: '2px', accentColor: '#0f172a', cursor: 'pointer' }}
                            />
                            <span>
                              I have read and agree to the KuduMart{' '}
                              <Link
                                to="/installment-agreement"
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{ color: '#0f172a', fontWeight: 600, textDecoration: 'underline' }}
                              >
                                Installment Agreement
                              </Link>{' '}
                              and{' '}
                              <Link
                                to="/return-policy"
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{ color: '#0f172a', fontWeight: 600, textDecoration: 'underline' }}
                              >
                                Return Policy
                              </Link>.
                            </span>
                          </label>

                          <Button
                            className="checkout-pay-button"
                            type="button"
                            icon={instDue === 0 ? Wallet : CalendarClock}
                            onClick={startInstallment}
                            disabled={!canPay || !acceptedInstallmentTerms}
                            loading={preparing}
                          >
                            {instDue === 0
                              ? instMeta.walletPayButtonLabel(money(depositVal))
                              : instMeta.reserveButtonLabel(money(instDue))}
                          </Button>
                        </>
                      );
                    })()}
                  </div>
                ) : (
                  (() => {
                    const totalVal = discountedTotal;
                    const walletUsedFull = applyWallet && walletBalance > 0 ? Math.min(walletBalance, totalVal) : 0;
                    const fullDue = Math.max(0, Math.round((totalVal - walletUsedFull) * 100) / 100);
                    return (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        {walletUsedFull > 0 && (
                          <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                              <span>Order Total:</span>
                              <span>{money(totalVal)}</span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#16a34a' }}>
                              <span>Wallet balance applied:</span>
                              <strong>-{money(walletUsedFull)}</strong>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '4px', borderTop: '1px solid #f1f5f9' }}>
                              <strong style={{ color: '#0f172a' }}>Amount due:</strong>
                              <strong style={{ color: '#0f172a', fontSize: '15px' }}>{money(fullDue)}</strong>
                            </div>
                          </div>
                        )}
                        <Button
                          className="checkout-pay-button"
                          type="button"
                          icon={fullDue === 0 ? Wallet : CreditCard}
                          onClick={startNaira}
                          disabled={!canPay}
                          loading={preparing}
                        >
                          {fullDue === 0 && couponDiscount > 0 && walletUsedFull === 0
                            ? `Complete Order with Coupon`
                            : fullDue === 0
                              ? `Pay ${money(totalVal)} with Wallet`
                              : fullDue < totalVal
                                ? `Pay Remaining ${money(fullDue)} via Card`
                                : 'Continue to secure payment'}
                        </Button>
                      </div>
                    );
                  })()
                )}
              </div>
            )
            : paymentReady ? <StripePayment clientSecret={paymentReady.clientSecret} publicKey={paymentReady.publicKey} amount={money(paymentReady.totalAmount, '$')} onPaid={completeOrder} onError={setConfirmationError}/>
            : preparing ? <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '16px 0', color: '#64748b', fontSize: 13 }}><span className="spinner" /><span>Calculating quote and preparing payment options…</span></div>
            : <div><Button loading={preparing} disabled={!canPay} onClick={startDollar} icon={CreditCard}>Proceed to payment options</Button><small style={{ display: 'block', marginTop: 8, color: '#64748b', fontSize: 12 }}>You will review your final quote and enter payment details before any charge is made.</small></div>}
          {confirmationError && !pendingPayment && (
            <div className="form-alert" role="alert" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div>{confirmationError}</div>
              {chargedInstallment && (
                <Button
                  type="button"
                  loading={confirming}
                  onClick={async () => {
                    setConfirming(true);
                    try {
                      await checkoutApi.confirmInstallment({
                        ...chargedInstallment.payload,
                        refId: chargedInstallment.refId,
                        useWallet: applyWallet,
                      });
                      setCartCount(0);
                      setInstallmentSuccess(true);
                      setChargedInstallment(null);
                    } catch (err) {
                      setConfirmationError(`Retry failed: ${err.message}. Please contact support with reference ${chargedInstallment.refId}.`);
                    } finally {
                      setConfirming(false);
                    }
                  }}
                  style={{ alignSelf: 'flex-start', marginTop: '6px' }}
                >
                  Complete Reservation with Paid Reference
                </Button>
              )}
            </div>
          )}
        </section>
      </div><aside className="checkout-summary"><h2>Order summary</h2><div className="checkout-summary__items">{items.map(item => <div className="checkout-summary__item" key={item.id}><div className="checkout-summary__image">{imageFor(item.product) && <img src={imageFor(item.product)} alt=""/>}</div><div><strong>{item.product?.name}</strong><span>Qty {item.quantity}</span></div></div>)}</div>
        {mode === 'NGN' && (
          <div style={{ margin: '14px 0', padding: '12px', borderRadius: '10px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', fontWeight: 700, color: '#172642', marginBottom: '8px' }}>
              <Tag size={14} color="#f36b31" /> Have a coupon code?
            </div>
            {appliedCoupon ? (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '8px 10px', borderRadius: '8px', background: '#e7f6ef', color: '#1e7a52', fontSize: '13px', fontWeight: 700 }}>
                <span>
                  {appliedCoupon.code} (-{money(couponDiscount)})
                </span>
                <button
                  type="button"
                  onClick={handleRemoveCoupon}
                  aria-label="Remove coupon"
                  style={{ border: 0, background: 'transparent', color: '#1e7a52', display: 'inline-flex', alignItems: 'center', cursor: 'pointer', padding: '2px' }}
                >
                  <X size={15} />
                </button>
              </div>
            ) : (
              <form onSubmit={handleApplyCoupon} style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  value={couponInput}
                  onChange={(e) => { setCouponInput(e.target.value.toUpperCase()); if (couponError) setCouponError(''); }}
                  placeholder="Enter code"
                  style={{ flex: 1, minWidth: 0, height: '38px', borderRadius: '8px', border: '1px solid #d8dee4', padding: '0 10px', fontSize: '13px', background: '#fff', color: '#17233c' }}
                />
                <Button type="submit" size="sm" variant="outline" loading={couponLoading} disabled={!couponInput.trim()}>
                  Apply
                </Button>
              </form>
            )}
            {couponError && <p style={{ margin: '6px 0 0', fontSize: '12px', color: '#b23b27', fontWeight: 600 }}>{couponError}</p>}
          </div>
        )}
        {mode === 'NGN' ? quote ? (
          <>
            <div className="checkout-summary__row"><span>Items</span><strong>{money(quote.subtotal)}</strong></div>
            <div className="checkout-summary__row"><span>Product charges</span><strong>{money(quote.charges)}</strong></div>
            <div className="checkout-summary__row"><span>Delivery</span><strong>{needsDelivery && deliveryFees.loading ? 'Checking…' : money(quote.delivery)}</strong></div>
            {couponDiscount > 0 && (
              <div className="checkout-summary__row" style={{ color: '#16a34a' }}>
                <span>Coupon ({appliedCoupon.code})</span>
                <strong>-{money(couponDiscount)}</strong>
              </div>
            )}
            {applyWallet && walletBalance > 0 && (
              <div className="checkout-summary__row" style={{ color: '#16a34a' }}>
                <span>Wallet credit applied</span>
                <strong>-{money(Math.min(walletBalance, discountedTotal))}</strong>
              </div>
            )}
            <div className="checkout-summary__total">
              <span>{(applyWallet && walletBalance > 0) || couponDiscount > 0 ? 'Total Due Now' : 'Total'}</span>
              <strong>
                {charges.loading || (needsDelivery && deliveryFees.loading)
                  ? 'Checking…'
                  : money(Math.max(0, discountedTotal - (applyWallet ? Math.min(walletBalance, discountedTotal) : 0)))}
              </strong>
            </div>
          </>
        ) : quoteError ? <><div className="checkout-summary__row"><span>Items</span><strong>{chargeQuote ? money(chargeQuote.subtotal) : '—'}</strong></div><div className="checkout-summary__row"><span>Product charges</span><strong>{chargeQuote ? money(chargeQuote.charges) : '—'}</strong></div><div className="checkout-summary__row"><span>Delivery</span><strong>Unavailable</strong></div><div className="checkout-summary__total"><span>Total</span><strong>—</strong></div></> : <p className="checkout-summary__hint">{needsDelivery && !hasAddress ? 'Add a delivery address to see your final total.' : 'Calculating your total…'}</p>
          : paymentReady ? <><div className="checkout-summary__row"><span>Items</span><strong>{money(paymentReady.paymentBreakdown?.subtotal, '$')}</strong></div><div className="checkout-summary__row"><span>Product charges</span><strong>{money(paymentReady.paymentBreakdown?.chargeAmount, '$')}</strong></div><div className="checkout-summary__total"><span>Total</span><strong>{money(paymentReady.totalAmount, '$')}</strong></div></> : preparing ? <p className="checkout-summary__hint">Calculating your payment quote…</p> : <p className="checkout-summary__hint">{needsDelivery && !hasAddress ? 'Add a delivery address to see your final total.' : 'Your final dollar total comes from the payment quote before you pay.'}</p>}
        <p className="checkout-summary__assurance"><ShieldCheck size={17}/> Your order is confirmed only after payment is verified. Covered by our <Link to="/return-policy" target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', fontWeight: 600, textDecoration: 'underline' }}>Return Policy</Link>.</p></aside></div>}
    {showAddress && <Modal title="Delivery address" onClose={() => setShowAddress(false)}><AddressForm onSaved={() => { setShowAddress(false); setPaymentReady(null); }} onCancel={() => setShowAddress(false)}/></Modal>}
    {messageModal && <Modal title={`Message ${sellerStoreName}`} onClose={() => setMessageModal(false)}><form className="offer-form" onSubmit={handleSendMessage}>{storeVendors.length > 1 && <label className="field" htmlFor="selectStoreVendor"><span className="field__label">Store / Seller to contact</span><select id="selectStoreVendor" className="field__input" value={activeStoreVendor?.storeId || ''} onChange={event => { const chosen = storeVendors.find(sv => sv.storeId === event.target.value); if (chosen) { setSelectedStoreVendor(chosen); const productList = chosen.productNames?.length ? `"${chosen.productNames.join(', ')}"` : 'items in my cart'; setMessageText(`Hi ${chosen.storeName}, I'd like to order ${productList}, but delivery to ${location?.city || 'my location'} is unavailable. Could you provide a delivery rate?`); } }}>{storeVendors.map(sv => <option key={sv.storeId} value={sv.storeId}>{sv.storeName} {sv.storeId === troubledStore?.storeId ? '(needs delivery rate update)' : ''}</option>)}</select></label>}<p>Ask <strong>{sellerStoreName}</strong> about delivery to your address or alternative options. Their reply will appear in your messages.</p><label className="field" htmlFor="checkoutMessage"><span className="field__label">Message</span><textarea id="checkoutMessage" className="field__input" rows="4" maxLength="2000" required value={messageText} onChange={event => setMessageText(event.target.value)} placeholder="What would you like to ask the seller?"/></label><Button type="submit" loading={sendingMessage} disabled={!messageText.trim()}>Send message</Button></form></Modal>}
    {orderSuccess && <Modal title="Order confirmed" icon={<CheckCircle2 size={20}/>} onClose={() => navigate('/account/orders', { replace: true })} footer={<Button icon={PackageCheck} onClick={() => navigate('/account/orders', { replace: true })}>View my orders</Button>}><div className="checkout-success"><span className="checkout-success__icon"><CheckCircle2 size={38}/></span><h3>Thank you for your order!</h3><p>Your payment was verified and your order has been placed successfully. You can follow its progress from your orders page.</p></div></Modal>}
    {installmentSuccess && (
      <Modal
        title={`${instMeta.name} Plan Confirmed`}
        icon={<CheckCircle2 size={20} />}
        onClose={() => navigate('/account/installments', { replace: true })}
        footer={
          <Button icon={CalendarClock} onClick={() => navigate('/account/installments', { replace: true })}>
            View my plans
          </Button>
        }
      >
        <div className="checkout-success">
          <span className="checkout-success__icon">
            <CheckCircle2 size={38} color="#16a34a" />
          </span>
          <h3>Your item is reserved!</h3>
          <p>
            Your initial deposit was verified and the product has been placed on hold exclusively for you. You can track upcoming due dates and make payments from your Installments page.
          </p>
        </div>
      </Modal>
    )}
  </div>;
}
