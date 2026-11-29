"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { isCloudinaryImageUrl, optimizedProductImageUrl } from "@/lib/product-image";
import { useCommerce } from "@/components/CommerceProvider";
import { loadMarketplaceCatalog, money, type Product, type Store } from "@/lib/marketplace";
import { productSlug } from "@/lib/product-slug";

function productFamilyKey(product: Product) {
  return [product.name, product.brand, product.category, product.variant].map((value) => (value || "").trim().toLowerCase()).join("\u001f");
}

function ProductDetailGallery({ product }: { product: Product }) {
  const images = [...new Set((product.image_gallery || []).filter(isCloudinaryImageUrl))];
  if (!images.length && isCloudinaryImageUrl(product.image_path)) images.push(product.image_path);
  const [selected, setSelected] = useState(0);
  const [loadedImage, setLoadedImage] = useState("");
  const image = images[Math.min(selected, Math.max(images.length - 1, 0))];
  const loaded = image === loadedImage;

  if (!image) return <div className="cs-detail-image cs-detail-image-fallback"><span>🏆</span><b>CITY <em>SPORTS</em></b></div>;
  return <div className="cs-detail-gallery">
    <div className="cs-detail-image">
      {!loaded && <div className="cs-product-image-placeholder" aria-hidden="true"><span>🏆</span><b>CITY <em>SPORTS</em></b></div>}
      <img src={optimizedProductImageUrl(image, 960)} alt={product.name} loading="eager" fetchPriority="high" decoding="async" style={{ opacity: loaded ? 1 : 0 }} onLoad={() => setLoadedImage(image)} />
    </div>
    {images.length > 1 && <div className="cs-detail-thumbnails" aria-label={`${product.name} photos`}>
      {images.slice(0, 8).map((photo, index) => <button key={photo} type="button" className={index === selected ? "active" : ""} aria-label={`Show photo ${index + 1} of ${product.name}`} aria-pressed={index === selected} onClick={() => setSelected(index)}>
        <img src={optimizedProductImageUrl(photo, 160)} alt="" loading="lazy" decoding="async" />
      </button>)}
    </div>}
  </div>;
}

function SimilarProductCard({ product }: { product: Product }) {
  const image = (product.image_gallery || []).find(isCloudinaryImageUrl) || product.image_path;
  return <article className="cs-product-card cs-similar-card">
    <Link className="cs-similar-image" href={`/product/${encodeURIComponent(productSlug(product.name))}`} aria-label={`View ${product.name} details`}>
      {isCloudinaryImageUrl(image)
        ? <img src={optimizedProductImageUrl(image, 400)} alt={product.name} loading="lazy" decoding="async" />
        : <div className="cs-product-image-placeholder"><span>🏆</span><b>CITY <em>SPORTS</em></b></div>}
    </Link>
    <div className="cs-product-info">
      <span className="cs-category-tag">{product.category || "Sports"}</span>
      <h3><Link href={`/product/${encodeURIComponent(productSlug(product.name))}`}>{product.name}</Link></h3>
      <p className="cs-product-brand">{[product.brand, product.variant].filter(Boolean).join(" · ") || "City Sports collection"}</p>
      <strong className="cs-similar-price">{money(Number(product.selling_price))}</strong>
    </div>
  </article>;
}

export default function ProductDetails({ slug }: { slug: string }) {
  const { cart, wishlist, addToCart, toggleWishlist, storageError } = useCommerce();
  const [store, setStore] = useState<Store | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setProducts([]);
    setSelectedId("");
    setLoading(true);
    setError("");
    void loadMarketplaceCatalog().then((catalog) => {
      if (cancelled) return;
      setStore(catalog.store);
      setProducts(catalog.products);
    }).catch((loadError: unknown) => {
      if (!cancelled) setError(loadError instanceof Error ? loadError.message : "The product could not be loaded.");
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [slug]);

  const requestedProduct = products.find((product) => productSlug(product.name) === slug);
  const family = requestedProduct ? products.filter((product) => productFamilyKey(product) === productFamilyKey(requestedProduct)) : [];
  const product = family.find((variant) => variant.id === selectedId) || requestedProduct;
  const sizes = [...new Set(family.map((variant) => variant.size.trim()).filter(Boolean))].sort();
  const colors = [...new Set(family
    .filter((variant) => !product?.size?.trim() || (variant.size || "").trim() === product.size.trim())
    .map((variant) => (variant.color || "").trim())
    .filter(Boolean))].sort();
  const recommendations = useMemo(() => {
    if (!product) return [];
    const currentFamily = productFamilyKey(product);
    const candidates = products.filter((candidate) => productFamilyKey(candidate) !== currentFamily);
    const sameCategory = candidates.filter((candidate) => candidate.category.trim() === product.category.trim());
    const pool = sameCategory.length ? sameCategory : candidates;
    const unique = new Map<string, Product>();
    for (const candidate of pool) {
      const key = productFamilyKey(candidate);
      if (!unique.has(key)) unique.set(key, candidate);
    }
    return [...unique.values()].slice(0, 4);
  }, [products, product]);
  const itemCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  const selectSize = (size: string) => {
    const matching = family.filter((variant) => (variant.size || "").trim() === size);
    setSelectedId((matching.find((variant) => (variant.color || "").trim() === (product?.color || "").trim()) || matching[0]).id);
  };
  const selectColor = (color: string) => {
    const matching = family.filter((variant) => (variant.color || "").trim() === color && (variant.size || "").trim() === (product?.size || "").trim());
    setSelectedId((matching[0] || family.find((variant) => (variant.color || "").trim() === color) || family[0]).id);
  };

  return <main className="marketplace city-sports cs-product-detail-page">
    <header className="cs-header">
      <div className="cs-nav">
        <Link className="cs-logo" href="/"><span className="cs-logo-mark">🏆</span><b>CITY <em>SPORTS</em></b></Link>
        <nav className="cs-nav-links" aria-label="Main navigation">
          <Link href="/#shop">Gear</Link><Link href="/cart">Cart ({itemCount})</Link><Link href="/#location">Location</Link>
        </nav>
      </div>
    </header>

    {storageError && <p className="cs-message cs-error" role="alert">{storageError}</p>}
    {error && <p className="cs-message cs-error" role="alert">{error}</p>}
    {loading ? <section className="cs-detail-shell"><div className="cs-detail-loading" role="status" aria-label="Loading product details" aria-busy="true">
      <div className="cs-skeleton-block cs-detail-loading-image" />
      <div className="cs-detail-loading-copy"><span className="cs-skeleton-block" /><span className="cs-skeleton-block" /><span className="cs-skeleton-block" /></div>
    </div></section> : product ? <>
      <section className="cs-detail-shell" aria-label={`${product.name} details`}>
        <Link className="cs-detail-back" href="/#shop">← Back to collection</Link>
        <div className="cs-detail-layout">
          <ProductDetailGallery key={product.id} product={product} />
          <div className="cs-detail-info">
            <span className="cs-category-tag">{product.category || "Sports"}</span>
            <h1>{product.name}</h1>
            <p className="cs-product-brand">{[product.brand, product.variant].filter(Boolean).join(" · ") || "City Sports collection"}</p>
            <strong className="cs-detail-price">{money(Number(product.selling_price))}</strong>
            <p className={`cs-detail-stock${product.stock < 1 ? " out-of-stock" : ""}`}>{product.stock > 0 ? `${product.stock} available` : "Sold out"}</p>
            {(sizes.length > 1 || colors.length > 1) && <div className="cs-detail-variants">
              {sizes.length > 1 && <label>Size<select value={product.size.trim()} onChange={(event) => selectSize(event.target.value)}>{sizes.map((size) => <option key={size}>{size}</option>)}</select></label>}
              {colors.length > 1 && <label>Colour<select value={product.color.trim()} onChange={(event) => selectColor(event.target.value)}>{colors.map((color) => <option key={color}>{color}</option>)}</select></label>}
            </div>}
            {(product.size?.trim() || product.color?.trim()) && <div className="cs-product-variant-meta">
              {product.size?.trim() && <span>Size: {product.size}</span>}
              {product.color?.trim() && <span>Colour: {product.color}</span>}
            </div>}
            {product.description?.trim() && <div className="cs-detail-description"><h2>Product details</h2><p>{product.description}</p></div>}
            <div className="cs-detail-actions">
              <button className="cs-add" type="button" disabled={product.stock < 1} onClick={() => addToCart(product.id, product.stock)}>{product.stock > 0 ? "+ Add to cart" : "Sold out"}</button>
              <button className={`cs-detail-wishlist${wishlist.includes(product.id) ? " active" : ""}`} type="button" aria-pressed={wishlist.includes(product.id)} onClick={() => toggleWishlist(product.id)}>{wishlist.includes(product.id) ? "♥ Saved" : "♡ Save to wishlist"}</button>
            </div>
            <small className="cs-detail-tax">{store?.gst_enabled ? `GST (${store.gst_rate}%) may apply at checkout.` : "Final order details are confirmed by the store."}</small>
          </div>
        </div>
      </section>

      <section className="cs-similar-section">
        <div className="cs-section-title"><small>— Based on your selection</small><h2>Similar <span>products</span></h2></div>
        {recommendations.length
          ? <>
            {recommendations.length > 1 && <p className="cs-swipe-hint">Swipe to explore more →</p>}
            <div className="cs-similar-track" aria-label="Similar product suggestions">{recommendations.map((suggestion) => <SimilarProductCard key={suggestion.id} product={suggestion} />)}</div>
          </>
          : <p className="cs-empty">No similar products are available right now.</p>}
      </section>
    </> : <section className="cs-detail-shell"><div className="cs-empty">{error || "This product is no longer available."}<br /><Link href="/#shop">Browse the collection</Link></div></section>}
    <footer className="cs-footer"><b>CITY SPORTS</b><p>Gear up. Game on.</p></footer>
  </main>;
}
