"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { isCloudinaryImageUrl, optimizedProductImageUrl } from "@/lib/product-image";
import { useCommerce } from "@/components/CommerceProvider";
import CartQuantityControl from "@/components/CartQuantityControl";
import ProductPrice from "@/components/ProductPrice";
import InstallAppButton from "@/components/InstallAppButton";
import { loadMarketplaceCatalog, type Product, type Store } from "@/lib/marketplace";
import { matchesProductSlug, productHref } from "@/lib/product-slug";
import { supabase } from "@/lib/supabase";

type Review = { id: string; rating: number; name: string; comment: string | null; created_at: string };
const ProductDetailGallery = dynamic(() => import("@/components/ProductDetailGallery"), {
  ssr: false,
  loading: () => <div className="cs-skeleton-block cs-detail-loading-image" aria-label="Loading product photos" />,
});
const ReviewForm = dynamic(() => import("@/components/ReviewForm"), {
  ssr: false,
  loading: () => <div className="cs-skeleton-block cs-review-form-skeleton" aria-label="Loading review form" />,
});

function productFamilyKey(product: Product) {
  return product.product_id || [product.name, product.brand, product.category].map((value) => (value || "").trim().toLowerCase()).join("\u001f");
}

function RatingSummary({ average, count }: { average: number; count: number }) {
  if (count < 1) return null;
  return <span className="cs-rating-summary" aria-label={`${average.toFixed(1)} out of 5 from ${count} reviews`}>
    <span aria-hidden="true">{"★".repeat(Math.round(average))}{"☆".repeat(5 - Math.round(average))}</span>
    <b>{average.toFixed(1)}</b><small>({count})</small>
  </span>;
}

function useApprovedReviews(productId: string | undefined, refreshKey: number) {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!productId || !supabase) return;
    let cancelled = false;
    setError("");
    void supabase.from("product_reviews")
      .select("id,rating,name,comment,created_at")
      .eq("product_id", productId)
      .eq("status", "approved")
      .order("created_at", { ascending: false })
      .limit(30)
      .then(({ data, error: loadError }) => {
        if (cancelled) return;
        if (loadError) setError(loadError.message);
        else setReviews((data || []) as Review[]);
      });
    return () => { cancelled = true; };
  }, [productId, refreshKey]);
  return { reviews, error };
}

function SimilarProductCard({ product, catalog }: { product: Product; catalog: Product[] }) {
  const image = (product.image_gallery || []).find(isCloudinaryImageUrl)
    || product.image_path
    || (product.product_image_gallery || []).find(isCloudinaryImageUrl)
    || product.product_image_path;
  return <article className="cs-product-card cs-similar-card">
    <Link className="cs-product-card-link" href={productHref(product, catalog)} aria-label={`View ${product.name} details`} />
      <div className="cs-similar-image">{isCloudinaryImageUrl(image)
        ? <Image src={image} loader={({ src, width }) => optimizedProductImageUrl(src, width)} sizes="(max-width: 600px) 50vw, (max-width: 1000px) 33vw, 25vw" alt={product.name} loading="lazy" width={400} height={400} />
        : <div className="cs-product-image-placeholder" aria-hidden="true"><span>🏆</span><b>CITY <em>SPORTS</em></b></div>}</div>
      <div className="cs-product-info">
        <span className="cs-category-tag">{product.category || "Sports"}</span>
        <h3>{product.name}</h3>
        <p className="cs-product-brand">{product.brand || "City Sports collection"}</p>
        <div className="cs-product-color-dots" aria-hidden="true" />
        <div className="cs-product-bottom"><div>
          <ProductPrice price={Number(product.selling_price)} mrp={product.mrp} />
          <RatingSummary average={Number(product.rating_average || 0)} count={Number(product.rating_count || 0)} />
          {product.stock > 0 ? <small>{product.stock} available</small> : <small className="cs-out-stock">Out of stock</small>}
        </div></div>
      </div>
  </article>;
}

export default function ProductDetails({
  slug,
  initialStore,
  initialProducts,
}: {
  slug: string;
  initialStore?: Store;
  initialProducts?: Product[];
}) {
  const router = useRouter();
  const { cart, wishlist, toggleWishlist, storageError } = useCommerce();
  const [store, setStore] = useState<Store | null>(initialStore || null);
  const [products, setProducts] = useState<Product[]>(initialProducts || []);
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(!initialProducts);
  const [error, setError] = useState("");
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    if (initialProducts && retryKey === 0) {
      setStore(initialStore || null);
      setProducts(initialProducts);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setProducts([]);
    setSelectedId("");
    setLoading(true);
    setError("");
    void loadMarketplaceCatalog({ refresh: retryKey > 0 }).then((catalog) => {
      if (cancelled) return;
      setStore(catalog.store);
      setProducts(catalog.products);
    }).catch((loadError: unknown) => {
      if (!cancelled) setError(loadError instanceof Error ? loadError.message : "The product could not be loaded.");
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [slug, retryKey, initialProducts, initialStore]);

  const requestedProduct = products.find((product) => matchesProductSlug(product, slug, products));
  const family = useMemo(() => requestedProduct
    ? products.filter((product) => productFamilyKey(product) === productFamilyKey(requestedProduct))
    : [], [products, requestedProduct]);
  const product = family.find((variant) => variant.id === selectedId) || requestedProduct;
  const sizes = [...new Set(family.map((variant) => variant.size.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const colors = [...new Set(family.map((variant) => variant.color.trim()).filter(Boolean))].sort();
  const { reviews, error: reviewsError } = useApprovedReviews(requestedProduct?.product_id || requestedProduct?.id, retryKey);

  useEffect(() => {
    if (!family.length) return;
    const params = new URLSearchParams(window.location.search);
    const requestedSize = params.get("size")?.trim().toLowerCase();
    const requestedColor = params.get("color")?.trim().toLowerCase();
    const requested = family.find((variant) =>
      (!requestedSize || variant.size.trim().toLowerCase() === requestedSize)
      && (!requestedColor || variant.color.trim().toLowerCase() === requestedColor));
    setSelectedId(requested?.id || family[0].id);
  }, [family, slug]);

  const recommendations = useMemo(() => {
    if (!product) return [];
    const currentFamily = productFamilyKey(product);
    const sameCategory = products.filter((candidate) =>
      productFamilyKey(candidate) !== currentFamily
      && candidate.section === product.section
      && candidate.category.trim().toLowerCase() === product.category.trim().toLowerCase());
    const unique = new Map<string, Product>();
    for (const candidate of sameCategory) {
      if (!unique.has(productFamilyKey(candidate))) unique.set(productFamilyKey(candidate), candidate);
    }
    return [...unique.values()].slice(0, 4);
  }, [products, product]);
  const itemCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  const updateVariantUrl = useCallback((variant: Product) => {
    setSelectedId(variant.id);
    const url = new URL(window.location.href);
    if (variant.color.trim()) url.searchParams.set("color", variant.color.trim());
    else url.searchParams.delete("color");
    if (variant.size.trim()) url.searchParams.set("size", variant.size.trim());
    else url.searchParams.delete("size");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, []);

  const selectSize = (size: string) => {
    if (!product) return;
    const matching = family.filter((variant) => variant.size.trim() === size);
    const next = matching.find((variant) => variant.color.trim() === product.color.trim() && variant.stock > 0)
      || matching.find((variant) => variant.stock > 0)
      || matching[0];
    if (next) updateVariantUrl(next);
  };
  const selectColor = (color: string) => {
    if (!product) return;
    const matching = family.filter((variant) => variant.color.trim() === color && variant.size.trim() === product.size.trim());
    const next = matching.find((variant) => variant.stock > 0)
      || family.find((variant) => variant.color.trim() === color && variant.stock > 0)
      || matching[0]
      || family.find((variant) => variant.color.trim() === color);
    if (next) updateVariantUrl(next);
  };
  const openWhatsApp = () => {
    if (!product) return;
    const variantText = [product.size && `Size: ${product.size}`, product.color && `Colour: ${product.color}`].filter(Boolean).join(", ");
    const link = window.location.href;
    const text = `Hi City Sports, I am interested in ${product.name}${variantText ? ` (${variantText})` : ""}. ${link}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  };
  const goBack = () => {
    if (window.history.length > 1) router.back();
    else router.push(product ? (product.section === "nutrition" ? "/nutrition" : "/sports") : "/");
  };

  return <main className="marketplace city-sports cs-product-detail-page">
    <header className="cs-header">
      <div className="cs-nav">
        <Link className="cs-logo" href="/"><span className="cs-logo-mark">🏆</span><b>CITY <em>SPORTS</em></b></Link>
        <nav className="cs-nav-links" aria-label="Main navigation">
          <Link href="/sports">Sports</Link><Link href="/nutrition">Nutrition</Link><Link href="/cart">Cart ({itemCount})</Link>
        </nav>
        <div className="cs-header-actions"><InstallAppButton /></div>
      </div>
    </header>

    {storageError && <p className="cs-message cs-error" role="alert">{storageError}</p>}
    {error && <section className="cs-detail-shell"><div className="cs-message cs-error" role="alert">{error}</div><button className="cs-add" type="button" onClick={() => setRetryKey((key) => key + 1)}>Retry</button></section>}
    {loading ? <section className="cs-detail-shell"><div className="cs-detail-loading" role="status" aria-label="Loading product details" aria-busy="true">
      <div className="cs-skeleton-block cs-detail-loading-image" />
      <div className="cs-detail-loading-copy"><span className="cs-skeleton-block" /><span className="cs-skeleton-block" /><span className="cs-skeleton-block" /><span className="cs-skeleton-block" /></div>
    </div></section> : product && !error ? <>
      <section className="cs-detail-shell" aria-label={`${product.name} details`}>
        <button className="cs-detail-back" type="button" onClick={goBack}>← Back to collection</button>
        <nav className="cs-breadcrumb" aria-label="Breadcrumb">
          <Link href="/">Home</Link><span>›</span>
          <Link href={product.section === "nutrition" ? "/nutrition" : "/sports"}>{product.section === "nutrition" ? "Nutrition" : "Sports"}</Link>
          <span>›</span><Link href={`${product.section === "nutrition" ? "/nutrition" : "/sports"}#shop`}>{product.category || "Other"}</Link>
          <span>›</span><span aria-current="page">{product.name}</span>
        </nav>
        <div className="cs-detail-layout">
          <ProductDetailGallery key={product.color || product.id} product={product} variants={family} />
          <div className="cs-detail-info">
            <span className="cs-category-tag">{product.category || "Sports"}</span>
            <h1>{product.name}</h1>
            <p className="cs-product-brand">{product.brand || "City Sports collection"}</p>
            <RatingSummary average={Number(product.rating_average || 0)} count={Number(product.rating_count || 0)} />
            <ProductPrice className="cs-detail-price" price={Number(product.selling_price)} mrp={product.mrp} />
            <p className={`cs-detail-stock${product.stock < 1 ? " out-of-stock" : ""}`}>
              {product.stock < 1 ? "Out of stock" : product.stock <= 3 ? `Only ${product.stock} left` : `${product.stock} available`}
            </p>
            {(sizes.length > 0 || colors.length > 0) && <div className="cs-detail-variants">
              {sizes.length > 0 && <label>Size<select value={product.size.trim()} onChange={(event) => selectSize(event.target.value)}>{sizes.map((size) => <option key={size} disabled={!family.some((variant) => variant.size.trim() === size && variant.stock > 0)}>{size}</option>)}</select></label>}
              {colors.length > 0 && <label>Colour<select value={product.color.trim()} onChange={(event) => selectColor(event.target.value)}>{colors.map((color) => <option key={color} disabled={!family.some((variant) => variant.color.trim() === color && variant.stock > 0)}>{color}</option>)}</select></label>}
            </div>}
            {product.description?.trim() && <div className="cs-detail-description"><h2>Product details</h2><p>{product.description}</p></div>}
            <div className="cs-detail-actions">
              <CartQuantityControl productId={product.id} productName={product.name} stock={product.stock} addLabel="+ Add to cart" detail />
              <button className="cs-whatsapp-order" type="button" onClick={openWhatsApp}>Order on WhatsApp</button>
              <button className={`cs-detail-wishlist${wishlist.includes(product.id) ? " active" : ""}`} type="button" aria-pressed={wishlist.includes(product.id)} onClick={() => toggleWishlist(product.id)}>{wishlist.includes(product.id) ? "♥ Saved" : "♡ Save to wishlist"}</button>
            </div>
            <small className="cs-detail-tax">{store?.gst_enabled ? `GST (${store.gst_rate}%) may apply at checkout.` : "Final order details are confirmed by the store."}</small>
          </div>
        </div>
      </section>

      <section className="cs-reviews-section cs-detail-shell" aria-labelledby="reviews-title">
        <div className="cs-section-title"><small>— Customer feedback</small><h2 id="reviews-title">Reviews <span>&amp; ratings</span></h2></div>
        <RatingSummary average={Number(product.rating_average || 0)} count={Number(product.rating_count || 0)} />
        {reviewsError && <p className="cs-error" role="alert">{reviewsError} <button type="button" onClick={() => setRetryKey((key) => key + 1)}>Retry</button></p>}
        {reviews.length ? <div className="cs-review-list">{reviews.map((review) => <article className="cs-review" key={review.id}>
          <span className="cs-review-rating" aria-label={`${review.rating} out of 5 stars`}>{"★".repeat(review.rating)}{"☆".repeat(5 - review.rating)}</span>
          <p>{review.name || "Guest"} · {new Date(review.created_at).toLocaleDateString()}</p>
          {review.comment && <blockquote>{review.comment}</blockquote>}
        </article>)}</div> : <p className="cs-muted">No approved reviews yet. Your feedback can help other customers.</p>}
        <ReviewForm productId={product.product_id || product.id} />
      </section>

      <section className="cs-similar-section">
        <div className="cs-section-title"><small>— More from this category</small><h2>You may <span>also like</span></h2></div>
        {recommendations.length
          ? <div className="cs-product-grid cs-similar-grid" aria-label="Similar product suggestions">{recommendations.map((suggestion) => <SimilarProductCard key={productFamilyKey(suggestion)} product={suggestion} catalog={products} />)}</div>
          : <p className="cs-empty">No similar products are available right now.</p>}
      </section>
    </> : !error && !loading && <section className="cs-detail-shell"><div className="cs-empty">This product is no longer available.<br /><Link href="/">Browse the collection</Link></div></section>}
    <footer className="cs-footer">
      <b>CITY SPORTS</b><p>Gear up. Game on.</p>
      <nav className="cs-legal-links" aria-label="Legal and company links">
        <Link href="/terms">Terms of use</Link><Link href="/privacy">Privacy</Link><Link href="/legal">Legal notice</Link><Link href="/company">Company</Link>
      </nav>
      <small>© {new Date().getFullYear()} City Sports. All rights reserved.</small>
    </footer>
  </main>;
}
