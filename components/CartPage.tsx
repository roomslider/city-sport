"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { isCloudinaryImageUrl, optimizedProductImageUrl } from "@/lib/product-image";
import { useCommerce } from "@/components/CommerceProvider";
import CartQuantityControl from "@/components/CartQuantityControl";
import ProductPrice from "@/components/ProductPrice";
import InstallAppButton from "@/components/InstallAppButton";
import { loadMarketplaceCatalog, money, productLabel, type Product, type Store } from "@/lib/marketplace";
import { productHref } from "@/lib/product-slug";
import CustomerAccountMenu from "@/components/CustomerAccountMenu";
import HeaderLocation from "@/components/HeaderLocation";
import { authRedirectUrl } from "@/lib/auth-url";

type AppliedCoupon = { code: string; discount_amount: number };
type CustomerOrder = {
  sale_id: string;
  bill_no: number;
  status: string;
  fulfillment_status: "pending" | "confirmed" | "preparing" | "ready" | "out_for_delivery" | "delivered" | "cancelled";
  sale_date: string;
  total: number;
  delivery_type: "delivery" | "pickup";
  payment_preference: "cash" | "upi";
  sale_items: Array<{ product_name: string; quantity: number; unit_price: number }>;
};

const customerOrderLabels: Record<CustomerOrder["fulfillment_status"], string> = {
  pending: "Pending",
  confirmed: "Confirmed",
  preparing: "Preparing",
  ready: "Ready",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  cancelled: "Cancelled",
};
type DeliveryDetails = {
  address: string;
  area: string;
  landmark: string;
  city: string;
  postalCode: string;
  instructions: string;
};

function ProductRating({ product }: { product: Product }) {
  const count = Number(product.rating_count || 0);
  if (count < 1) return null;
  const average = Number(product.rating_average || 0);
  return <span className="cs-rating-summary" aria-label={`${average.toFixed(1)} out of 5 from ${count} reviews`}>
    <span aria-hidden="true">{"★".repeat(Math.round(average))}{"☆".repeat(5 - Math.round(average))}</span>
    <b>{average.toFixed(1)}</b><small>({count})</small>
  </span>;
}

function CartSkeleton() {
  return <div className="cs-checkout-grid cs-cart-skeleton" role="status" aria-label="Loading cart" aria-busy="true">
    <div className="cs-cart-items" aria-hidden="true">
      {[0, 1].map((item) => <div className="cs-cart-item" key={item}>
        <span className="cs-skeleton-block cs-skeleton-cart-image" />
        <div className="cs-skeleton-cart-copy"><span className="cs-skeleton-block" /><span className="cs-skeleton-block" /></div>
        <span className="cs-skeleton-block cs-skeleton-quantity" />
      </div>)}
    </div>
    <div className="cs-cart-footer" aria-hidden="true">
      <span className="cs-skeleton-block cs-skeleton-summary-title" />
      {[0, 1, 2].map((row) => <div className="cs-skeleton-summary-row" key={row}>
        <span className="cs-skeleton-block" /><span className="cs-skeleton-block" />
      </div>)}
      <div className="cs-skeleton-fields"><span className="cs-skeleton-block" /><span className="cs-skeleton-block" /></div>
      <span className="cs-skeleton-block cs-skeleton-submit" />
    </div>
  </div>;
}

export default function CartPage() {
  const { cart, wishlist, ready, storageError, setCartQuantity, removeFromCart, clearCart, removeFromWishlist } = useCommerce();
  const [store, setStore] = useState<Store | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [email, setEmail] = useState("");
  const [accountUserId, setAccountUserId] = useState("");
  const [authReady, setAuthReady] = useState(false);
  const [customerProfileReady, setCustomerProfileReady] = useState(false);
  const [customerProfileLoading, setCustomerProfileLoading] = useState(false);
  const [deliveryType, setDeliveryType] = useState<"delivery" | "pickup">("delivery");
  const [delivery, setDelivery] = useState<DeliveryDetails>({
    address: "",
    area: "",
    landmark: "",
    city: "Indore",
    postalCode: "",
    instructions: "",
  });
  const [paymentPreference, setPaymentPreference] = useState<"cash" | "upi">("cash");
  const [location, setLocation] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locationMessage, setLocationMessage] = useState("");
  const automaticLocationRequested = useRef(false);
  const [couponCode, setCouponCode] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(null);
  const [couponMessage, setCouponMessage] = useState("");
  const [couponBusy, setCouponBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [signInBusy, setSignInBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [customerOrders, setCustomerOrders] = useState<CustomerOrder[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const itemCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return;
    }
    const fillName = (sessionUser: User | null) => {
      setAccountUserId(sessionUser?.id || "");
      const profileName = sessionUser?.user_metadata?.full_name || sessionUser?.user_metadata?.name;
      if (typeof profileName === "string" && profileName.trim()) {
        setName((current) => current || profileName.trim());
      }
      const profileEmail = sessionUser?.email;
      if (typeof profileEmail === "string" && profileEmail.trim()) {
        setEmail((current) => current || profileEmail.trim());
      }
    };
    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (sessionError) setError(`Could not check your account session: ${sessionError.message}`);
      fillName(data.session?.user || null);
      setAuthReady(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      fillName(session?.user || null);
      setAuthReady(true);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadMarketplaceCatalog().then((catalog) => {
      if (cancelled) return;
      setStore(catalog.store);
      setProducts(catalog.products);
    }).catch((loadError: unknown) => {
      if (!cancelled) setError(loadError instanceof Error ? loadError.message : "The marketplace could not be loaded.");
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!supabase || !accountUserId) {
      setCustomerProfileReady(false);
      setCustomerProfileLoading(false);
      return;
    }
    const client = supabase;
    let active = true;
    setCustomerProfileLoading(true);
    void (async () => {
      try {
        const { data, error: profileError } = await client.rpc("get_customer_profile");
        if (profileError) throw profileError;
        const profile = Array.isArray(data) ? data[0] : data;
        if (!active) return;
        const ready = !!profile && typeof profile.mobile === "string" && typeof profile.username === "string";
        setCustomerProfileReady(ready);
        if (ready) setMobile(profile.mobile);
      } catch (profileError) {
        if (active) {
          setCustomerProfileReady(false);
          setError(`Customer profile could not be loaded: ${profileError instanceof Error ? profileError.message : "unknown error"}`);
        }
      } finally {
        if (active) setCustomerProfileLoading(false);
      }
    })();
    return () => { active = false; };
  }, [accountUserId]);

  useEffect(() => {
    const onProfileUpdated = (event: Event) => {
      const profile = (event as CustomEvent<{ username: string; mobile: string }>).detail;
      if (!profile || typeof profile.mobile !== "string") return;
      setMobile(profile.mobile);
      setCustomerProfileReady(true);
    };
    window.addEventListener("citysports:customer-profile-updated", onProfileUpdated);
    return () => window.removeEventListener("citysports:customer-profile-updated", onProfileUpdated);
  }, []);

  useEffect(() => {
    if (!supabase || !store || !accountUserId) {
      setCustomerOrders([]);
      return;
    }
    const client = supabase;
    let cancelled = false;
    let firstLoad = true;
    let interval: number | undefined;
    setHistoryLoading(true);
    const refreshOrders = async () => {
      try {
        const { data, error: historyError } = await client.rpc("list_customer_orders", { p_slug: store.slug });
        if (cancelled) return;
        if (historyError) {
          setCustomerOrders([]);
          setError(`Order history could not be loaded: ${historyError.message}`);
        } else {
          setCustomerOrders((data || []) as CustomerOrder[]);
        }
      } catch (historyError) {
        if (!cancelled) setError(`Order history could not be loaded: ${historyError instanceof Error ? historyError.message : "unknown error"}`);
      } finally {
        if (firstLoad && !cancelled) {
          firstLoad = false;
          setHistoryLoading(false);
        }
      }
    };
    const timer = window.setTimeout(() => {
      void refreshOrders();
      interval = window.setInterval(() => void refreshOrders(), 30_000);
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (interval !== undefined) window.clearInterval(interval);
    };
  }, [supabase, store, accountUserId]);

  const subtotal = useMemo(() => cart.reduce((sum, item) => {
    const product = products.find((entry) => entry.id === item.product_id);
    return sum + (product ? Number(product.selling_price) * item.quantity : 0);
  }, 0), [cart, products]);
  const discountAmount = appliedCoupon?.discount_amount || 0;
  const taxableSubtotal = Math.max(0, subtotal - discountAmount);
  const gst = store?.gst_enabled ? taxableSubtotal * Number(store.gst_rate) / 100 : 0;
  const total = taxableSubtotal + gst;
  const canCheckout = authReady && !!accountUserId && customerProfileReady
    && !customerProfileLoading
    && cart.length > 0 && cart.every((item) => {
    const product = products.find((entry) => entry.id === item.product_id);
    return !!product && item.quantity <= product.stock;
  });

  const signInForCheckout = async () => {
    if (!supabase) {
      setError("Sign-in is unavailable right now.");
      return;
    }
    setSignInBusy(true);
    setError("");
    const { error: signInError } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: authRedirectUrl("/cart") },
    });
    if (signInError) {
      setSignInBusy(false);
      setError(signInError.message);
    }
  };
  const recommendedProducts = useMemo(() => {
    const cartFamilies = new Set(cart.map((item) =>
      products.find((product) => product.id === item.product_id)?.product_id || item.product_id));
    const families = new Map<string, Product>();
    for (const product of products) {
      const familyId = product.product_id || product.id;
      if (!product.active || product.stock < 1 || cartFamilies.has(familyId) || families.has(familyId)) continue;
      families.set(familyId, product);
    }
    return [...families.values()]
      .sort((a, b) => Number(b.rating_count || 0) - Number(a.rating_count || 0)
        || Number(b.rating_average || 0) - Number(a.rating_average || 0)
        || a.sort_order - b.sort_order)
      .slice(0, 4);
  }, [cart, products]);

  useEffect(() => {
    if (!appliedCoupon || !store || !supabase) return;
    let cancelled = false;
    void (async () => {
      try {
        const { data, error: validationError } = await supabase.rpc("validate_online_coupon", {
          p_slug: store.slug,
          p_code: appliedCoupon.code,
          p_subtotal: subtotal,
        });
        if (cancelled) return;
        if (validationError) {
          setCouponMessage(validationError.message);
          setAppliedCoupon(null);
          return;
        }
        const result = Array.isArray(data) ? data[0] : data;
        if (!result?.is_valid) {
          setCouponMessage(result?.message || "Coupon is no longer valid for this cart.");
          setAppliedCoupon(null);
        } else {
          setAppliedCoupon({ code: appliedCoupon.code, discount_amount: Number(result.discount_amount) });
          setCouponMessage(result.message || "Coupon applied.");
        }
      } catch (validationError) {
        if (!cancelled) {
          setCouponMessage(validationError instanceof Error ? validationError.message : "Coupon could not be revalidated.");
          setAppliedCoupon(null);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [appliedCoupon?.code, store, subtotal]);

  async function applyCoupon() {
    if (!supabase || !store || !couponCode.trim() || subtotal <= 0) return;
    setCouponBusy(true);
    setCouponMessage("");
    setError("");
    try {
      const { data, error: validationError } = await supabase.rpc("validate_online_coupon", {
        p_slug: store.slug,
        p_code: couponCode.trim().toUpperCase(),
        p_subtotal: subtotal,
      });
      if (validationError) throw new Error(validationError.message);
      const result = Array.isArray(data) ? data[0] : data;
      if (!result?.is_valid) {
        setAppliedCoupon(null);
        setCouponMessage(result?.message || "This coupon is not valid.");
        return;
      }
      setCouponCode(couponCode.trim().toUpperCase());
      setAppliedCoupon({ code: couponCode.trim().toUpperCase(), discount_amount: Number(result.discount_amount) });
      setCouponMessage(result.message || "Coupon applied.");
    } catch (couponError) {
      setAppliedCoupon(null);
      setCouponMessage(couponError instanceof Error ? couponError.message : "Coupon could not be checked.");
    } finally {
      setCouponBusy(false);
    }
  }

  const useCurrentLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setLocationMessage("Location is not supported by this browser. You can still enter your address.");
      return;
    }
    setLocationMessage("Getting your location…");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocation({ latitude: coords.latitude, longitude: coords.longitude });
        setLocationMessage("Map pin added. Your typed address is still used for delivery.");
      },
      (locationError) => {
        setLocationMessage(locationError.code === locationError.PERMISSION_DENIED
          ? "Location permission was denied. Enter your address manually or allow location in browser settings."
          : "Could not get your location. Enter your address manually and try again.");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  }, []);

  useEffect(() => {
    if (!accountUserId || !customerProfileReady || deliveryType !== "delivery" || automaticLocationRequested.current) return;
    automaticLocationRequested.current = true;
    useCurrentLocation();
  }, [accountUserId, customerProfileReady, deliveryType, useCurrentLocation]);

  async function submitOrder(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !store || !accountUserId || !customerProfileReady || !canCheckout) return;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const { data: saleId, error: orderError } = await supabase.rpc("place_online_checkout", {
        p_slug: store.slug,
        p_customer_name: name.trim(),
        p_mobile: mobile.trim(),
        p_items: cart.map((item) => ({ variant_id: item.product_id, quantity: item.quantity })),
        p_coupon_code: appliedCoupon?.code || null,
        p_delivery_type: deliveryType,
        p_delivery_address: deliveryType === "delivery" ? delivery.address.trim() : null,
        p_delivery_area: deliveryType === "delivery" ? delivery.area.trim() : null,
        p_delivery_landmark: deliveryType === "delivery" ? delivery.landmark.trim() : null,
        p_delivery_city: deliveryType === "delivery" ? delivery.city.trim() : null,
        p_delivery_postal_code: deliveryType === "delivery" ? delivery.postalCode.trim() : null,
        p_delivery_latitude: deliveryType === "delivery" ? location?.latitude ?? null : null,
        p_delivery_longitude: deliveryType === "delivery" ? location?.longitude ?? null : null,
        p_delivery_instructions: deliveryType === "delivery" ? delivery.instructions.trim() : null,
        p_customer_email: email.trim() || null,
        p_payment_preference: paymentPreference,
      });
      if (orderError) throw new Error(orderError.message);
      if (typeof saleId !== "string") throw new Error("Order was received, but its confirmation reference is missing. Contact the shop.");
      let pushSubscription: PushSubscriptionJSON | null = null;
      if ("Notification" in window && Notification.permission === "granted" && "serviceWorker" in navigator) {
        try {
          pushSubscription = (await (await navigator.serviceWorker.ready).pushManager.getSubscription())?.toJSON() || null;
        } catch (subscriptionError) {
          console.error("Could not read the customer's push subscription.", subscriptionError);
        }
      }
      try {
        const pushResponse = await fetch("/api/push/order-created", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ saleId, slug: store.slug, subscription: pushSubscription }),
        });
        const pushResult = await pushResponse.json() as { error?: string; notified?: boolean; configured?: boolean };
        if (!pushResponse.ok) throw new Error(pushResult.error || "Push notification could not be sent.");
        if (!pushResult.configured) setError("Order received. The shop will contact you; owner push notifications are not configured yet.");
        else if (!pushResult.notified) setError("Order received. The shop will contact you; the owner has no active push subscription.");
      } catch (pushError) {
        console.error("Could not notify the shop about a new order.", pushError);
        setError(`Order received, but the shop notification failed: ${pushError instanceof Error ? pushError.message : "unknown error"}`);
      }
      clearCart();
      setName("");
      setMobile("");
      setEmail("");
      setDelivery({
        address: "",
        area: "",
        landmark: "",
        city: "Indore",
        postalCode: "",
        instructions: "",
      });
      setLocation(null);
      setLocationMessage("");
      setDeliveryType("delivery");
      setPaymentPreference("cash");
      setCouponCode("");
      setAppliedCoupon(null);
      setCouponMessage("");
      setSuccess(`Order #${saleId.slice(0, 8).toUpperCase()} received. Keep this reference; the shop will confirm stock and contact you about ${deliveryType === "delivery" ? "delivery" : "pickup"} and payment.`);
      if ("Notification" in window && Notification.permission === "granted") {
        try {
          new Notification("City Sports", { body: "Order request received. The shop will contact you soon." });
        } catch {
          setError("Order received, but the browser notification could not be shown.");
        }
      }
      try {
        const catalog = await loadMarketplaceCatalog({ refresh: true });
        setProducts(catalog.products);
      } catch (catalogError) {
        setError(`Order received, but the catalog could not be refreshed: ${catalogError instanceof Error ? catalogError.message : "unknown error"}`);
      }
    } catch (orderError) {
      setError(orderError instanceof Error ? orderError.message : "The order could not be submitted.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="marketplace city-sports cart-page">
    <div className="cs-ambient" aria-hidden="true"><span className="cs-blob cs-blob-one" /><span className="cs-blob cs-blob-two" /><span className="cs-blob cs-blob-three" /></div>
    <header className="cs-header">
      <div className="cs-nav">
        <div className="cs-brand-block">
          <Link className="cs-logo" href="/"><span className="cs-logo-mark">🏆</span><b>CITY <em>SPORTS</em></b></Link>
          <HeaderLocation />
        </div>
        <nav className="cs-nav-links" aria-label="Main navigation">
          <Link href="/sports">Sports</Link><Link href="/nutrition">Nutrition</Link><a href="#wishlist">Wishlist ({wishlist.length})</a><Link href="/#location">Location</Link>
        </nav>
        <div className="cs-header-actions">
          <InstallAppButton />
          <CustomerAccountMenu />
          <Link className="cs-header-cart" href="/cart" aria-label={`Open cart, ${itemCount} items`}>🛒 <span>{itemCount}</span></Link>
        </div>
      </div>
    </header>

    <section className="cs-section cs-cart-section" aria-labelledby="cart-title">
      <div className="cs-section-title"><small>— Review your order</small><h1 id="cart-title">Your <span>cart</span></h1></div>
      {storageError && <p className="cs-message cs-error" role="alert">{storageError}</p>}
      {error && <p className="cs-message cs-error" role="alert">{error}</p>}
      {success && <p className="cs-message cs-success" role="status">{success}</p>}
      {!ready || loading ? <CartSkeleton /> : cart.length ? <>
        <div className="cs-checkout-grid">
          <div className="cs-cart-items">
            <div className="cs-cart-list-heading"><strong>{itemCount} {itemCount === 1 ? "item" : "items"}</strong><button type="button" onClick={() => { if (confirm("Remove all items from your cart?")) clearCart(); }}>Clear cart</button></div>
            {cart.map((item) => {
              const product = products.find((entry) => entry.id === item.product_id);
              if (!product) return <div className="cs-cart-item cs-unavailable" key={item.product_id}>
                <div className="cs-cart-item-copy"><h3>Saved item unavailable</h3><p>This product is no longer listed. Remove it to continue.</p></div>
                <button className="cs-remove" type="button" aria-label="Remove unavailable item" onClick={() => removeFromCart(item.product_id)}>🗑️</button>
              </div>;
              return <div className="cs-cart-item" key={item.product_id}>
                <div className="cs-cart-item-image">{isCloudinaryImageUrl(product.image_path) ? <img src={optimizedProductImageUrl(product.image_path, 240)} alt="" decoding="async" /> : "🏅"}</div>
                <div className="cs-cart-item-copy">
                  <h3>{productLabel(product)}</h3>
                  <small className="cs-cart-category">{product.section === "nutrition" ? "Nutrition" : "Sports"} · {product.category}</small>
                  {product.description?.trim() && <p>{product.description}</p>}
                  <ProductPrice className="cs-cart-item-price" price={Number(product.selling_price)} mrp={product.mrp} />
                  <small>{item.quantity} × {money(Number(product.selling_price))} = {money(Number(product.selling_price) * item.quantity)}</small>
                  {item.quantity > product.stock && <p className="cs-stock-warning">Only {product.stock} currently available. Adjust the quantity to continue.</p>}
                </div>
                <div className="cs-quantity">
                  <button type="button" aria-label={`Remove one ${product.name}`} onClick={() => setCartQuantity(item.product_id, item.quantity - 1, product.stock)}>−</button>
                  <b>{item.quantity}</b>
                  <button type="button" aria-label={`Add one ${product.name}`} disabled={item.quantity >= product.stock} onClick={() => setCartQuantity(item.product_id, item.quantity + 1, product.stock)}>+</button>
                </div>
                <button className="cs-remove" type="button" aria-label={`Remove ${product.name}`} onClick={() => removeFromCart(item.product_id)}>🗑️</button>
              </div>;
            })}
            <Link className="cs-continue-shopping" href="/#shop">← Continue shopping</Link>
          </div>
          <form className="cs-cart-footer" onSubmit={submitOrder}>
            <h2>Order summary <small>({itemCount} {itemCount === 1 ? "item" : "items"})</small></h2>
            <div className="cs-coupon-entry">
              <label htmlFor="coupon-code">Coupon code</label>
              <div className="cs-coupon-controls">
                <input id="coupon-code" value={couponCode} maxLength={30} autoComplete="off" disabled={!!appliedCoupon} onChange={(event) => { setCouponCode(event.target.value.toUpperCase()); setCouponMessage(""); }} placeholder="Enter code" />
                {appliedCoupon
                  ? <button type="button" className="btn alt" onClick={() => { setAppliedCoupon(null); setCouponCode(""); setCouponMessage("Coupon removed."); }}>Remove</button>
                  : <button type="button" className="btn alt" disabled={couponBusy || subtotal <= 0 || !couponCode.trim()} onClick={() => void applyCoupon()}>{couponBusy ? "Checking…" : "Apply"}</button>}
              </div>
              {couponMessage && <small className={appliedCoupon ? "cs-coupon-valid" : "cs-coupon-error"} role="status">{couponMessage}</small>}
            </div>
            <div className="cs-total"><span>Subtotal</span><b>{money(subtotal)}</b></div>
            {appliedCoupon && <div className="cs-total cs-coupon-total"><span>Coupon ({appliedCoupon.code})</span><b>− {money(discountAmount)}</b></div>}
            {store?.gst_enabled && <div className="cs-total cs-gst"><span>GST ({store.gst_rate}%)</span><b>{money(gst)}</b></div>}
            <div className="cs-total cs-grand-total"><span>Total</span><b>{money(total)}</b></div>
            <fieldset className="cs-checkout-details">
              <legend>Contact &amp; fulfillment</legend>
              <div className="cs-checkout-choice">
                <label><input type="radio" name="delivery-type" checked={deliveryType === "delivery"} onChange={() => setDeliveryType("delivery")} /> Home delivery</label>
                <label><input type="radio" name="delivery-type" checked={deliveryType === "pickup"} onChange={() => setDeliveryType("pickup")} /> Pick up in store</label>
              </div>
              <div className="cs-customer-fields">
                <div><label htmlFor="order-name">Full name</label><input id="order-name" autoComplete="name" required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} /></div>
                <div><label htmlFor="order-mobile">Mobile number</label><input id="order-mobile" autoComplete="tel-national" required inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} value={mobile} onChange={(event) => setMobile(event.target.value.replace(/\D/g, "").slice(0, 10))} /></div>
                <div className="cs-checkout-wide"><label htmlFor="order-email">Email (optional)</label><input id="order-email" type="email" autoComplete="email" maxLength={320} value={email} onChange={(event) => setEmail(event.target.value)} /></div>
                {deliveryType === "delivery" && <>
                  <div className="cs-checkout-wide"><label htmlFor="delivery-address">House / flat, building and street</label><input id="delivery-address" autoComplete="address-line1" required minLength={8} maxLength={240} value={delivery.address} onChange={(event) => setDelivery({ ...delivery, address: event.target.value })} placeholder="House number, building, street" /></div>
                  <div><label htmlFor="delivery-area">Area / locality</label><input id="delivery-area" autoComplete="address-level3" required minLength={2} maxLength={120} value={delivery.area} onChange={(event) => setDelivery({ ...delivery, area: event.target.value })} /></div>
                  <div><label htmlFor="delivery-landmark">Nearby landmark</label><input id="delivery-landmark" required minLength={2} maxLength={120} value={delivery.landmark} onChange={(event) => setDelivery({ ...delivery, landmark: event.target.value })} /></div>
                  <div><label htmlFor="delivery-city">City</label><input id="delivery-city" autoComplete="address-level2" required minLength={2} maxLength={80} value={delivery.city} onChange={(event) => setDelivery({ ...delivery, city: event.target.value })} /></div>
                  <div><label htmlFor="delivery-pin">PIN code</label><input id="delivery-pin" autoComplete="postal-code" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={delivery.postalCode} onChange={(event) => setDelivery({ ...delivery, postalCode: event.target.value.replace(/\D/g, "").slice(0, 6) })} /></div>
                  <div className="cs-checkout-wide">
                    <button className="btn alt" type="button" onClick={useCurrentLocation}>📍 Add map pin</button>
                    {location && <button className="btn alt" type="button" onClick={() => { setLocation(null); setLocationMessage("Map pin removed."); }}>Remove pin</button>}
                    {locationMessage && <small className="cs-location-message" role="status">{locationMessage}</small>}
                  </div>
                  <div className="cs-checkout-wide"><label htmlFor="delivery-instructions">Delivery instructions (optional)</label><textarea id="delivery-instructions" maxLength={300} rows={2} value={delivery.instructions} onChange={(event) => setDelivery({ ...delivery, instructions: event.target.value })} placeholder="Gate, floor, or a good time to call" /></div>
                </>}
                <div className="cs-checkout-wide"><label htmlFor="payment-preference">Preferred payment</label><select id="payment-preference" value={paymentPreference} onChange={(event) => setPaymentPreference(event.target.value === "upi" ? "upi" : "cash")}><option value="cash">Cash on delivery / at pickup</option><option value="upi">UPI directly to the shop</option></select><small>Payment is arranged with the shop; no online payment is taken here.</small></div>
              </div>
            </fieldset>
            {authReady && !accountUserId ? (
              <button className="cs-place-order" type="button" disabled={signInBusy || !supabase} onClick={() => void signInForCheckout()}>
                {signInBusy ? "Opening Google…" : "Continue with Google"}
              </button>
            ) : (
              <button className="cs-place-order" type="submit" disabled={busy || !canCheckout}>
                {busy ? "Placing order…" : "Place order"}
              </button>
            )}
            {authReady && !accountUserId && <small>Google sign-in is required to place an order.</small>}
            {accountUserId && !customerProfileReady && <small>
              {customerProfileLoading ? "Loading your customer profile…" : "Complete your username and mobile profile from the Account menu before placing an order."}
            </small>}
            <small>The shop will confirm availability and contact you about your order.</small>
          </form>
        </div>
      </> : <div className="cs-cart-empty"><span>🛒</span><p>Your cart is empty.<br /><Link href="/sports">Browse sports</Link> or <Link href="/nutrition">nutrition</Link> products.</p></div>}
    </section>

    <section className="cs-section cs-order-history-section" aria-labelledby="order-history-title">
      <div className="cs-section-title"><small>— Your online orders</small><h2 id="order-history-title">Order <span>history &amp; status</span></h2></div>
      <div className="cs-order-history">
        {!accountUserId ? (
          <p className="cs-empty">Sign in to view your order history and live status.</p>
        ) : historyLoading ? (
          <p className="cs-empty">Loading your orders…</p>
        ) : customerOrders.length ? (
          <div className="cs-order-history-list">
            {customerOrders.map((order) => (
              <article className="cs-order-history-card" key={order.sale_id}>
                <header>
                  <div>
                    <strong>Order B{order.bill_no}</strong>
                    <small>{new Date(order.sale_date).toLocaleString()}</small>
                  </div>
                  <span className={`cs-order-status cs-order-status-${order.fulfillment_status}`}>
                    {customerOrderLabels[order.fulfillment_status] || order.fulfillment_status}
                  </span>
                </header>
                <ol className="cs-order-timeline" aria-label="Order status">
                  {(["pending", "confirmed", "preparing", "ready", order.delivery_type === "delivery" ? "out_for_delivery" : "delivered", ...(order.delivery_type === "delivery" ? ["delivered"] : [])] as CustomerOrder["fulfillment_status"][])
                    .filter((status, index, statuses) => statuses.indexOf(status) === index)
                    .map((status) => {
                      const allStatuses: CustomerOrder["fulfillment_status"][] = [
                        "pending", "confirmed", "preparing", "ready",
                        ...(order.delivery_type === "delivery" ? ["out_for_delivery" as const] : []),
                        "delivered",
                      ];
                      const reached = order.fulfillment_status === "cancelled"
                        ? false
                        : allStatuses.indexOf(status) <= allStatuses.indexOf(order.fulfillment_status);
                      return <li className={reached ? "reached" : ""} key={status}>
                        <span>{reached ? "✓" : "•"}</span>
                        <b>{customerOrderLabels[status]}</b>
                      </li>;
                    })}
                  {order.fulfillment_status === "cancelled" && <li className="reached cancelled"><span>×</span><b>Cancelled</b></li>}
                </ol>
                <div className="cs-order-history-details">
                  <div>
                    <span>{order.delivery_type === "delivery" ? "Home delivery" : "Store pickup"}</span>
                    <span>{order.payment_preference === "upi" ? "UPI preference" : "Cash preference"}</span>
                  </div>
                  <strong>{money(Number(order.total))}</strong>
                </div>
                <ul className="cs-order-history-items">
                  {order.sale_items.map((item, index) => (
                    <li key={`${item.product_name}-${index}`}>
                      <span>{item.product_name} × {item.quantity}</span>
                      <b>{money(Number(item.unit_price) * Number(item.quantity))}</b>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        ) : (
          <p className="cs-empty">No orders found for this account yet.</p>
        )}
      </div>
    </section>

    {recommendedProducts.length > 0 && <section className="cs-section cs-cart-recommendations" aria-labelledby="cart-recommendations-title">
      <div className="cs-section-title"><small>— Popular picks</small><h2 id="cart-recommendations-title">Recommended <span>for you</span></h2></div>
      <div className="cs-product-grid cs-similar-grid">
        {recommendedProducts.map((product) => <article className="cs-product-card" key={product.product_id || product.id}>
          <Link className="cs-product-card-link" href={productHref(product, products)} aria-label={`View ${product.name} details`} />
          <div className="product-gallery">
            {isCloudinaryImageUrl(product.image_path)
              ? <img className="product-image" src={optimizedProductImageUrl(product.image_path, 400)} alt={product.name} loading="lazy" decoding="async" width="400" height="400" />
              : <div className="product-placeholder cs-branded-placeholder"><span>🏆</span><b>CITY <em>SPORTS</em></b></div>}
          </div>
          <div className="cs-product-info">
            <span className="cs-category-tag">{product.category || "Other"}</span>
            <h3>{product.name}</h3>
            <p className="cs-product-brand">{product.brand || "City Sports collection"}</p>
            <div className="cs-product-color-dots" aria-hidden="true" />
            <div className="cs-product-bottom">
              <div>
                <ProductPrice price={Number(product.selling_price)} mrp={product.mrp} />
                <ProductRating product={product} />
                <small>{product.stock} available</small>
              </div>
              <CartQuantityControl productId={product.id} productName={product.name} stock={product.stock} addLabel="+ Add" />
            </div>
          </div>
        </article>)}
      </div>
    </section>}

    <section className="cs-section cs-wishlist-section" id="wishlist" aria-labelledby="wishlist-title">
      <div className="cs-section-title"><small>— Saved for later</small><h2 id="wishlist-title">Your <span>wishlist</span></h2></div>
      {!ready ? <div className="cs-empty">Loading your wishlist…</div> : wishlist.length ? <div className="cs-wishlist-grid">
        {wishlist.map((productId) => {
          const product = products.find((entry) => entry.id === productId);
          if (!product) return <article className="cs-wishlist-item" key={productId}>
            <div><h3>Saved item unavailable</h3><p>This product is no longer listed.</p></div>
            <button type="button" className="btn alt small" onClick={() => removeFromWishlist(productId)}>Remove</button>
          </article>;
          return <article className="cs-wishlist-item" key={product.id}>
            {isCloudinaryImageUrl(product.image_path) ? <img src={optimizedProductImageUrl(product.image_path, 400)} alt={product.name} loading="lazy" decoding="async" /> : <div className="cs-wishlist-placeholder">🏅</div>}
            <div className="cs-wishlist-copy">
              <h3>{productLabel(product)}</h3>
              {product.description?.trim() && <p>{product.description}</p>}
              <ProductPrice price={Number(product.selling_price)} mrp={product.mrp} />
              <ProductRating product={product} />
            </div>
            <div className="cs-wishlist-actions">
              <CartQuantityControl productId={product.id} productName={product.name} stock={product.stock} addLabel="+ Add to cart" />
              <button type="button" className="btn alt small" onClick={() => removeFromWishlist(product.id)}>Remove</button>
            </div>
          </article>;
        })}
      </div> : <div className="cs-cart-empty"><span>♡</span><p>No saved items yet.<br />Tap the heart on a product to add it here.</p></div>}
    </section>

    <div className="cs-order-cta cart-page-back"><Link className="cs-cta cs-cta-ghost" href="/#shop">Continue shopping</Link></div>
    <footer className="cs-footer">
      <b>CITY SPORTS</b><p>Gear up. Game on.</p>
      <nav className="cs-legal-links" aria-label="Legal and company links">
        <Link href="/terms">Terms of use</Link><Link href="/privacy">Privacy</Link><Link href="/legal">Legal notice</Link><Link href="/company">Company</Link>
      </nav>
      <small>© {new Date().getFullYear()} City Sports. All rights reserved. · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">Map data © OpenStreetMap contributors</a></small>
    </footer>
  </main>;
}
