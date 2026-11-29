"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { isCloudinaryImageUrl, optimizedProductImageUrl } from "@/lib/product-image";
import { useCommerce } from "@/components/CommerceProvider";
import { loadMarketplaceCatalog, money, productLabel, type Product, type Store } from "@/lib/marketplace";
import { productSlug } from "@/lib/product-slug";
import StoreMap from "@/components/StoreMap";

function ProductGallery({ product, priority }: { product: Pick<Product, "id" | "name" | "image_path" | "image_gallery">; priority: boolean }) {
  const images = [...new Set((product.image_gallery || []).filter(isCloudinaryImageUrl))];
  if (!images.length && isCloudinaryImageUrl(product.image_path)) images.push(product.image_path);
  const [selected, setSelected] = useState(0);
  const selectedImage = images[Math.min(selected, Math.max(images.length - 1, 0))];
  const [loadedImage, setLoadedImage] = useState("");
  const imageLoaded = loadedImage === selectedImage;

  if (!selectedImage) return <div className="product-gallery">
    <Link className="product-placeholder cs-branded-placeholder cs-product-image-link" href={`/product/${encodeURIComponent(productSlug(product.name))}`} aria-label={`View ${product.name} details`}><span>🏆</span><b>CITY <em>SPORTS</em></b></Link>
  </div>;
  return <div className="product-gallery">
    <Link className="cs-product-image-link" href={`/product/${encodeURIComponent(productSlug(product.name))}`} aria-label={`View ${product.name} details`}>
      {!imageLoaded && <div className="cs-product-image-placeholder" aria-hidden="true"><span>🏆</span><b>CITY <em>SPORTS</em></b></div>}
      <img className="product-image" src={optimizedProductImageUrl(selectedImage, 640)} alt={product.name} loading={priority ? "eager" : "lazy"} decoding="async" fetchPriority={priority ? "high" : "auto"} style={{ opacity: imageLoaded ? 1 : 0 }} onLoad={() => setLoadedImage(selectedImage)} />
    </Link>
    {images.length > 1 && <div className="product-thumbnails" aria-label={`${product.name} photos`}>
      {images.slice(0, 8).map((image, index) => <button
        key={image}
        type="button"
        className={index === selected ? "active" : ""}
        aria-label={`Show photo ${index + 1} of ${product.name}`}
        aria-pressed={index === selected}
        onClick={() => setSelected(index)}
      ><img src={optimizedProductImageUrl(image, 160)} alt="" loading="lazy" decoding="async" /></button>)}
    </div>}
  </div>;
}

function ProductSkeleton() {
  return <article className="cs-product-card cs-skeleton-card" aria-hidden="true">
    <div className="cs-skeleton-block cs-skeleton-image"><span>🏆</span><b>CITY <em>SPORTS</em></b></div>
    <div className="cs-product-info">
      <span className="cs-skeleton-block cs-skeleton-tag" />
      <span className="cs-skeleton-block cs-skeleton-title" />
      <div className="cs-skeleton-copy"><span /><span /></div>
      <div className="cs-skeleton-bottom">
        <div><span className="cs-skeleton-block cs-skeleton-price" /><span className="cs-skeleton-block cs-skeleton-stock" /></div>
        <span className="cs-skeleton-block cs-skeleton-button" />
      </div>
    </div>
  </article>;
}

function ProductCard({ variants, add, wishlist, toggleWishlist, priority }: {
  variants: Product[];
  add: (product: Product) => void;
  wishlist: string[];
  toggleWishlist: (productId: string) => void;
  priority: boolean;
}) {
  const [selectedId, setSelectedId] = useState(variants[0].id);
  const selected = variants.find((product) => product.id === selectedId) || variants[0];
  const wishlisted = wishlist.includes(selected.id);
  const [heartSpark, setHeartSpark] = useState<{ productId: string; key: number } | null>(null);
  const heartSparkKey = heartSpark?.productId === selected.id ? heartSpark.key : 0;
  const sizes = [...new Set(variants.map((product) => product.size.trim()).filter(Boolean))].sort();
  const colors = [...new Set(variants
    .filter((product) => !selected.size.trim() || product.size.trim() === selected.size.trim())
    .map((product) => product.color.trim())
    .filter(Boolean))].sort();

  const selectSize = (size: string) => {
    const sameSize = variants.filter((product) => product.size.trim() === size);
    setSelectedId((sameSize.find((product) => product.color.trim() === selected.color.trim()) || sameSize[0]).id);
  };
  const selectColor = (color: string) => {
    const sameColor = variants.filter((product) => product.color.trim() === color && product.size.trim() === selected.size.trim());
    setSelectedId((sameColor[0] || variants.find((product) => product.color.trim() === color) || variants[0]).id);
  };

  return <article className="cs-product-card">
    <ProductGallery key={selected.id} product={selected} priority={priority} />
    <button className={`cs-product-wishlist${wishlisted ? " active" : ""}`} type="button" aria-label={wishlisted ? `Remove ${selected.name} from wishlist` : `Add ${selected.name} to wishlist`} aria-pressed={wishlisted} onClick={() => {
      toggleWishlist(selected.id);
      setHeartSpark(wishlisted ? null : (current) => ({ productId: selected.id, key: (current?.key || 0) + 1 }));
    }}>
      <span key={heartSparkKey} className={`cs-heart-icon${heartSparkKey ? " cs-heart-sparking" : ""}`}>{wishlisted ? "♥" : "♡"}</span>
      {heartSparkKey > 0 && <span key={`spark-${heartSparkKey}`} className="cs-heart-spark" aria-hidden="true">✦</span>}
    </button>
    <div className="cs-product-info">
      <span className="cs-category-tag">{selected.category || "Sports"}</span>
      <h3><Link href={`/product/${encodeURIComponent(productSlug(selected.name))}`}>{selected.name}</Link></h3>
      <p className="cs-product-brand">{[selected.brand, selected.variant].filter(Boolean).join(" · ") || "City Sports collection"}</p>
      {(selected.size.trim() || selected.color.trim()) && <div className="cs-product-variant-meta">
        {selected.size.trim() && <span>Size: {selected.size}</span>}
        {selected.color.trim() && <span>Colour: {selected.color}</span>}
      </div>}
      {selected.description?.trim() && <p className="cs-product-description">{selected.description}</p>}
      {(sizes.length > 1 || colors.length > 1) && <div className="variant-selectors">
        {sizes.length > 1 && <div><label>Size</label><select value={selected.size.trim()} onChange={(event) => selectSize(event.target.value)}>{sizes.map((size) => <option key={size}>{size}</option>)}</select></div>}
        {colors.length > 1 && <div><label>Colour</label><select value={selected.color.trim()} onChange={(event) => selectColor(event.target.value)}>{colors.map((color) => <option key={color}>{color}</option>)}</select></div>}
      </div>}
      <div className="cs-product-bottom">
        <div><strong>{money(Number(selected.selling_price))}</strong><small>{selected.stock} available</small></div>
        <button className="cs-add" type="button" disabled={selected.stock < 1} onClick={() => add(selected)}>
          {selected.stock > 0 ? "+ Add" : "Sold out"}
        </button>
      </div>
    </div>
  </article>;
}

export default function Marketplace() {
  const [store, setStore] = useState<Store | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const { cart, wishlist, addToCart, storageError, toggleWishlist } = useCommerce();
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [loading, setLoading] = useState(true);
  const [quoteIndex, setQuoteIndex] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const catalog = await loadMarketplaceCatalog();
        if (cancelled) return;
        setStore(catalog.store);
        setProducts(catalog.products);
        setLoading(false);
      } catch (loadError) {
        if (cancelled) return;
        setError(loadError instanceof Error ? loadError.message : "The marketplace could not be loaded.");
        setLoading(false);
      }
    }

    void load();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setQuoteIndex((index) => (index + 1) % 6), 4200);
    return () => window.clearInterval(timer);
  }, []);

  const categories = useMemo(() => [...new Set(products.map((p) => p.category.trim() || "Other"))].sort(), [products]);
  const families = useMemo(() => {
    const grouped = new Map<string, Product[]>();
    for (const product of products) {
      const key = [product.name, product.brand, product.category, product.variant].map((value) => value.trim().toLowerCase()).join("\u001f");
      grouped.set(key, [...(grouped.get(key) || []), product]);
    }
    return [...grouped.values()].map((variants) => variants.sort((a, b) => a.size.localeCompare(b.size) || a.color.localeCompare(b.color)));
  }, [products]);
  const shown = useMemo(() => families.filter((variants) =>
    (category === "All" || (variants[0].category.trim() || "Other") === category) &&
    variants.some((p) => `${p.name} ${p.description || ""} ${p.brand} ${p.category} ${p.variant} ${p.size} ${p.color}`.toLowerCase().includes(search.toLowerCase()))
  ), [families, category, search]);
  const itemCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const quotes = [
    "AAJ KA PASINA, KAL KI JEET.",
    "RUKNA NAHI, JHUKNA NAHI.",
    "ROZ THODA BEHTAR BANO.",
    "JEETNE WALE ROZ MEHNAT KARTE HAIN.",
    "PEHLA KADAM HI SABSE BADA HAI.",
    "GEAR UP. GAME ON.",
  ];

  const add = (product: Product) => addToCart(product.id, product.stock);

  return <main className="marketplace city-sports" onPointerMove={(event) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty("--spot-x", `${event.clientX - bounds.left}px`);
    event.currentTarget.style.setProperty("--spot-y", `${event.clientY - bounds.top}px`);
  }}>
    <div className="cs-ambient" aria-hidden="true"><span className="cs-blob cs-blob-one" /><span className="cs-blob cs-blob-two" /><span className="cs-blob cs-blob-three" /></div>
    <header className="cs-header">
      <div className="cs-nav">
        <a className="cs-logo" href="#top"><span className="cs-logo-mark">🏆</span><b>CITY <em>SPORTS</em></b></a>
        <nav className="cs-nav-links" aria-label="Main navigation">
          <a href="#shop">Gear</a><Link href="/cart">Cart ({itemCount})</Link><Link href="/cart#wishlist">Wishlist ({wishlist.length})</Link><a href="#location">Location</a><a href="#how">How to order</a><a href="#about">About</a><a href="#faq">FAQ</a><a href="#contact">Contact</a>
        </nav>
        {itemCount > 0 && <Link className="cs-header-cart" href="/cart">Cart <span>{itemCount}</span></Link>}
      </div>
    </header>

    <section className="cs-hero" id="top">
      <div className="cs-hero-copy">
        <span className="cs-tag">Premium sports gear · Online store</span>
        <h1>GEAR <em>UP.</em><br /><span>GAME</span> <em>ON.</em></h1>
        <p>Cricket, football, badminton, gym equipment aur sportswear — apna game upgrade karne ke liye sab ek jagah.</p>
        <div className="cs-cta-row">
          <a className="cs-cta" href="#shop">Shop now</a>
          <a className="cs-cta cs-cta-ghost" href="#how">How to order</a>
        </div>
      </div>
      <div className="cs-hero-art" aria-hidden="true">
        <span className="cs-ring" /><span className="cs-ring cs-ring-two" /><span className="cs-disc">🏏</span>
        <span className="cs-orb cs-orb-one">⚽</span><span className="cs-orb cs-orb-two">🏸</span><span className="cs-orb cs-orb-three">🏀</span><span className="cs-orb cs-orb-four">🥊</span>
      </div>
    </section>

    <div className="cs-marquee" aria-hidden="true"><div>
      <span>🏏 CRICKET</span><span>⚽ FOOTBALL</span><span>🏸 BADMINTON</span><span>🏀 BASKETBALL</span><span>🏋️ GYM EQUIPMENT</span><span>👕 SPORTSWEAR</span><span>👟 SHOES</span>
      <span>🏏 CRICKET</span><span>⚽ FOOTBALL</span><span>🏸 BADMINTON</span><span>🏀 BASKETBALL</span><span>🏋️ GYM EQUIPMENT</span><span>👕 SPORTSWEAR</span><span>👟 SHOES</span>
    </div></div>

    <section className="cs-shop" id="shop">
      <div className="cs-section-title"><small>— The collection</small><h2>Choose your <span>gear</span></h2></div>
      <div className="cs-tools">
        <div className="cs-chips" aria-label="Filter by category">
          {["All", ...categories].map((item) => <button key={item} type="button" className={`cs-chip ${category === item ? "active" : ""}`} onClick={() => setCategory(item)}>{item === "All" ? "🏆" : "🏅"} {item}</button>)}
        </div>
        <input className="cs-search" aria-label="Search products" placeholder="🔍 Product search karo..." value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>
      {error && <p className="cs-message cs-error" role="alert">{error}</p>}
      {storageError && <p className="cs-message cs-error" role="alert">{storageError}</p>}
      {loading ? <div className="cs-product-grid cs-skeleton-grid" role="status" aria-label="Loading products" aria-busy="true">
        {Array.from({ length: 6 }, (_, index) => <ProductSkeleton key={index} />)}
      </div> : shown.length ? <div className="cs-product-grid">
        {shown.map((variants, index) => <ProductCard key={variants[0].id} variants={variants} add={add} wishlist={wishlist} toggleWishlist={toggleWishlist} priority={index === 0} />)}
      </div> : <div className="cs-empty">{products.length ? "😕 Koi product nahi mila." : "No products are currently available."}</div>}
    </section>

    <div className="cs-features">
      <article><span>📦</span><h3>Live collection</h3><p>Browse products currently listed by the store.</p></article>
      <article><span>✅</span><h3>Stock checked</h3><p>Availability is confirmed when your order is placed.</p></article>
      <article><span>🛒</span><h3>Easy ordering</h3><p>Build your cart and send your request online.</p></article>
      <article><span>💬</span><h3>Store follow-up</h3><p>The shop will contact you to confirm the details.</p></article>
    </div>

    <section className="cs-section" id="how">
      <div className="cs-section-title"><small>— Easy &amp; fast</small><h2>How to <span>order</span></h2></div>
      <div className="cs-steps">
        <article><span className="cs-step-number">01</span><span className="cs-step-icon">🛍️</span><h3>Choose your gear</h3><p>Browse the collection, select a size or colour if available, then add your product to the cart.</p></article>
        <article><span className="cs-step-number">02</span><span className="cs-step-icon">🛒</span><h3>Review your cart</h3><p>Check quantities and the total before sending your order request.</p></article>
        <article><span className="cs-step-number">03</span><span className="cs-step-icon">📲</span><h3>Place your order</h3><p>Share your name and mobile number so the store can follow up with you.</p></article>
        <article><span className="cs-step-number">04</span><span className="cs-step-icon">✅</span><h3>Confirm the details</h3><p>The shop will confirm product availability, payment and delivery or pickup.</p></article>
      </div>
      <div className="cs-order-cta"><Link className="cs-cta" href="/cart">Open cart</Link><small>No online payment is collected at checkout.</small></div>
    </section>

    <section className="cs-section" id="about">
      <div className="cs-section-title"><small>— Our store</small><h2>About <span>City Sports</span></h2></div>
      <div className="cs-about-grid">
        <div className="cs-about-text">
          <p>Find sports and fitness products in one place. Browse the live collection, check available variants and send an order request directly to the store.</p>
          <p>Whether you are choosing new equipment or looking for the right size, the store can help confirm the details before your order is finalized.</p>
          <p>Product availability and final delivery or pickup arrangements are confirmed by the shop after your request is received.</p>
        </div>
        <div className="cs-stats">
          <div><b>{products.length}</b><span>Products listed</span></div>
          <div><b>{categories.length}</b><span>Categories</span></div>
          <div><b>{store?.gst_enabled ? `${store.gst_rate}%` : "—"}</b><span>GST at checkout</span></div>
          <div><b>LIVE</b><span>Store catalog</span></div>
        </div>
      </div>
      <div className="cs-trust">
        <article><span>🧾</span><div><h3>Clear totals</h3><p>See your cart subtotal and applicable GST before you submit.</p></div></article>
        <article><span>🎨</span><div><h3>Product variants</h3><p>Choose from available sizes and colours where listed.</p></div></article>
        <article><span>📦</span><div><h3>Availability confirmed</h3><p>The store checks stock as it processes your order.</p></div></article>
        <article><span>🤝</span><div><h3>Direct follow-up</h3><p>Your mobile number helps the store confirm your request.</p></div></article>
      </div>
    </section>

    <section className="cs-motive" aria-label="Daily motivation">
      <small>— Daily dose</small>
      <div className="cs-quote" key={quoteIndex}>{quotes[quoteIndex]}</div>
      <div className="cs-mottos"><span>Discipline</span><span>Consistency</span><span>Never give up</span></div>
    </section>

    <section className="cs-section" id="contact">
      <div className="cs-section-title"><small>— Get in touch</small><h2>Store <span>details</span></h2></div>
      <div className="cs-contact-grid">
        <div className="cs-contact-box">
          <div className="cs-contact-item"><span>🏆</span><div><h3>Store</h3><p>City Sports</p></div></div>
          <div className="cs-contact-item"><span>🛍️</span><div><h3>Browse</h3><a href="#shop">View the live product collection</a></div></div>
          <div className="cs-contact-item"><span>📲</span><div><h3>Order support</h3><p>Submit your cart and the store will contact you to confirm availability and delivery details.</p></div></div>
        </div>
        <div className="cs-contact-card">
          <span className="cs-contact-pin">📍</span><small>Need help choosing?</small>
          <h3>We’re here to help you gear up.</h3>
          <p>Add products to your cart and share your contact details. The shop will follow up about your request.</p>
          <Link className="cs-cta" href="/cart">Start an order</Link>
        </div>
      </div>
    </section>

    <section className="cs-section" id="location">
      <div className="cs-section-title"><small>— Find us</small><h2>Visit <span>our store</span></h2></div>
      <div className="cs-map-panel">
        <StoreMap />
        <div className="cs-map-details">
          <p>B1, Prince Palace, AB Road, Janki Nagar, opposite Sky Heights, Navlakha, Indore, Madhya Pradesh 452001<br /><small>Shop pin: 22°41′51.0″N, 75°52′34.9″E</small></p>
          <a href="https://www.google.com/maps/dir/?api=1&destination=22.6975%2C75.8763611&travelmode=driving" target="_blank" rel="noreferrer">Open store in Google Maps ↗</a>
        </div>
      </div>
    </section>

    <section className="cs-section" id="faq">
      <div className="cs-section-title"><small>— Questions &amp; answers</small><h2>Frequently asked <span>questions</span></h2></div>
      <div className="cs-faq-list">
        <details open><summary>How do I place an order?</summary><div className="cs-answer">Add products to your cart, enter your name and 10-digit mobile number, then submit the order request.</div></details>
        <details><summary>Is online payment collected?</summary><div className="cs-answer">No. The store will contact you to confirm payment and delivery or pickup details.</div></details>
        <details><summary>Are the products in stock?</summary><div className="cs-answer">The catalog shows current stock information. The store confirms availability when processing your order.</div></details>
        <details><summary>Can I choose a size or colour?</summary><div className="cs-answer">If a product has variants, select an available size or colour on its product card before adding it.</div></details>
        <details><summary>What happens after I submit my request?</summary><div className="cs-answer">The shop receives your order request and follows up to confirm the items and arrange payment and delivery or pickup.</div></details>
      </div>
    </section>

    <footer className="cs-footer">
      <b>CITY SPORTS</b>
      <p>Gear up. Game on.</p>
      <small>© {new Date().getFullYear()} City Sports. All rights reserved.</small>
    </footer>

  </main>;
}
