"use client";

import { type FormEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { isCloudinaryImageUrl, optimizedProductImageUrl } from "@/lib/product-image";
import { useCommerce } from "@/components/CommerceProvider";
import { loadMarketplaceCatalog, money, productLabel, type Product, type Store } from "@/lib/marketplace";
import CustomerAccountMenu from "@/components/CustomerAccountMenu";

type AppliedCoupon = { code: string; discount_amount: number };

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
  const { cart, wishlist, ready, storageError, addToCart, setCartQuantity, removeFromCart, clearCart, removeFromWishlist } = useCommerce();
  const [store, setStore] = useState<Store | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [couponCode, setCouponCode] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(null);
  const [couponMessage, setCouponMessage] = useState("");
  const [couponBusy, setCouponBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const itemCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  useEffect(() => {
    if (!supabase) return;
    const fillName = (sessionUser: User | null) => {
      const profileName = sessionUser?.user_metadata?.full_name || sessionUser?.user_metadata?.name;
      if (typeof profileName === "string" && profileName.trim()) {
        setName((current) => current || profileName.trim());
      }
    };
    void supabase.auth.getSession().then(({ data }) => fillName(data.session?.user || null));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => fillName(session?.user || null));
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

  const subtotal = useMemo(() => cart.reduce((sum, item) => {
    const product = products.find((entry) => entry.id === item.product_id);
    return sum + (product ? Number(product.selling_price) * item.quantity : 0);
  }, 0), [cart, products]);
  const discountAmount = appliedCoupon?.discount_amount || 0;
  const taxableSubtotal = Math.max(0, subtotal - discountAmount);
  const gst = store?.gst_enabled ? taxableSubtotal * Number(store.gst_rate) / 100 : 0;
  const total = taxableSubtotal + gst;
  const canCheckout = cart.length > 0 && cart.every((item) => {
    const product = products.find((entry) => entry.id === item.product_id);
    return !!product && item.quantity <= product.stock;
  });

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

  async function submitOrder(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !store || !canCheckout) return;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const { error: orderError } = await supabase.rpc("place_variant_online_order", {
        p_slug: store.slug,
        p_customer_name: name.trim(),
        p_mobile: mobile.trim(),
        p_items: cart.map((item) => ({ variant_id: item.product_id, quantity: item.quantity })),
        p_coupon_code: appliedCoupon?.code || null,
      });
      if (orderError) throw new Error(orderError.message);
      clearCart();
      setName("");
      setMobile("");
      setCouponCode("");
      setAppliedCoupon(null);
      setCouponMessage("");
      setSuccess("Order received. The shop will confirm stock and contact you to arrange payment/delivery.");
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
        <Link className="cs-logo" href="/"><span className="cs-logo-mark">🏆</span><b>CITY <em>SPORTS</em></b></Link>
        <nav className="cs-nav-links" aria-label="Main navigation">
          <Link href="/sports">Sports</Link><Link href="/nutrition">Nutrition</Link><a href="#wishlist">Wishlist ({wishlist.length})</a><Link href="/#location">Location</Link>
        </nav>
        <div className="cs-header-actions">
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
                  <span>{money(Number(product.selling_price) * item.quantity)}</span>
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
            <div className="cs-customer-fields">
              <div><label htmlFor="order-name">Name</label><input id="order-name" required value={name} onChange={(event) => setName(event.target.value)} /></div>
              <div><label htmlFor="order-mobile">Mobile (10 digits)</label><input id="order-mobile" required inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} value={mobile} onChange={(event) => setMobile(event.target.value.replace(/\D/g, "").slice(0, 10))} /></div>
            </div>
            <button className="cs-whatsapp" disabled={busy || !canCheckout}>{busy ? "Submitting…" : "📲 Place order request"}</button>
            <small>No online payment is collected. The shop will contact you to confirm your order.</small>
          </form>
        </div>
      </> : <div className="cs-cart-empty"><span>🛒</span><p>Your cart is empty.<br /><Link href="/sports">Browse sports</Link> or <Link href="/nutrition">nutrition</Link> products.</p></div>}
    </section>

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
              <strong>{money(Number(product.selling_price))}</strong>
            </div>
            <div className="cs-wishlist-actions">
              <button type="button" className="cs-add" disabled={product.stock < 1} onClick={() => addToCart(product.id, product.stock)}>{product.stock > 0 ? "+ Add to cart" : "Sold out"}</button>
              <button type="button" className="btn alt small" onClick={() => removeFromWishlist(product.id)}>Remove</button>
            </div>
          </article>;
        })}
      </div> : <div className="cs-cart-empty"><span>♡</span><p>No saved items yet.<br />Tap the heart on a product to add it here.</p></div>}
    </section>

    <div className="cs-order-cta cart-page-back"><Link className="cs-cta cs-cta-ghost" href="/#shop">Continue shopping</Link></div>
    <footer className="cs-footer"><b>CITY SPORTS</b><p>Gear up. Game on.</p></footer>
  </main>;
}
