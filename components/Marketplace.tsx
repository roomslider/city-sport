"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { isCloudinaryImageUrl, optimizedProductImageSrcSet, optimizedProductImageUrl } from "@/lib/product-image";
import { useCommerce } from "@/components/CommerceProvider";
import { invalidateMarketplaceCatalog, loadMarketplaceCatalog, money, type Product, type Store } from "@/lib/marketplace";
import { productHref } from "@/lib/product-slug";
import { supabase } from "@/lib/supabase";
import CustomerAccountMenu from "@/components/CustomerAccountMenu";

const AdminProductControls = dynamic(() => import("@/components/AdminProductControls"), { ssr: false });
const AdminSortableGrid = dynamic(() => import("@/components/AdminSortableGrid"), { ssr: false });
const StoreMap = dynamic(() => import("@/components/StoreMap"), {
  ssr: false,
  loading: () => <div className="cs-skeleton-block cs-leaflet-map" role="status" aria-label="Loading store map" />,
});

function ProductGallery({ product, variants, priority }: { product: Product; variants: Product[]; priority: boolean }) {
  const sameColor = variants.filter((variant) => variant.color.trim().toLowerCase() === product.color.trim().toLowerCase());
  const images = [...new Set(sameColor.flatMap((variant) => [...(variant.image_gallery || []), variant.image_path || ""]).filter(isCloudinaryImageUrl))];
  if (!images.length) {
    images.push(...new Set(variants.flatMap((variant) => [
      ...(variant.product_image_gallery || []),
      variant.product_image_path || "",
      ...(variant.image_gallery || []),
      variant.image_path || "",
    ]).filter(isCloudinaryImageUrl)));
  }
  const [selected, setSelected] = useState(0);
  const selectedImage = images[Math.min(selected, Math.max(images.length - 1, 0))];
  const [loadedImage, setLoadedImage] = useState("");
  const imageLoaded = loadedImage === selectedImage;

  if (!selectedImage) return <div className="product-gallery">
    <div className="product-placeholder cs-branded-placeholder"><span>🏆</span><b>CITY <em>SPORTS</em></b></div>
  </div>;
  return <div className="product-gallery">
    {!imageLoaded && <div className="cs-product-image-placeholder" aria-hidden="true"><span>🏆</span><b>CITY <em>SPORTS</em></b></div>}
    <img className="product-image" src={optimizedProductImageUrl(selectedImage, 400)} srcSet={optimizedProductImageSrcSet(selectedImage, [320, 400, 640, 960])} alt={product.name} loading={priority ? "eager" : "lazy"} decoding="async" fetchPriority={priority ? "high" : "auto"} width="400" height="400" sizes="(max-width: 600px) 50vw, (max-width: 1000px) 33vw, 25vw" style={{ opacity: imageLoaded ? 1 : 0 }} onLoad={() => setLoadedImage(selectedImage)} />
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

function RatingSummary({ average, count }: { average: number; count: number }) {
  if (count < 1) return null;
  return <span className="cs-rating-summary" aria-label={`${average.toFixed(1)} out of 5 from ${count} reviews`}>
    <span aria-hidden="true">{"★".repeat(Math.round(average))}{"☆".repeat(5 - Math.round(average))}</span>
    <b>{average.toFixed(1)}</b><small>({count})</small>
  </span>;
}

function ProductSkeleton() {
  return <article className="cs-product-card cs-skeleton-card" aria-hidden="true">
    <div className="product-gallery"><div className="cs-skeleton-block cs-skeleton-image"><span>🏆</span><b>CITY <em>SPORTS</em></b></div></div>
    <div className="cs-product-info">
      <span className="cs-skeleton-block cs-skeleton-tag" />
      <span className="cs-skeleton-block cs-skeleton-title" />
      <span className="cs-skeleton-block cs-skeleton-brand" />
      <span className="cs-skeleton-block cs-skeleton-colors" />
      <div className="cs-skeleton-bottom">
        <div><span className="cs-skeleton-block cs-skeleton-price" /><span className="cs-skeleton-block cs-skeleton-rating" /><span className="cs-skeleton-block cs-skeleton-stock" /></div>
        <span className="cs-skeleton-block cs-skeleton-button" />
      </div>
    </div>
  </article>;
}

const nutritionProductCategories = ["Whey Protein", "Plant Protein", "Creatine", "Pre-Workout", "BCAA/EAA", "Mass Gainer", "Vitamins", "Omega-3", "Herbal"];
const sportsProductCategories = ["Cricket", "Football", "Badminton", "Tennis", "Gym & Fitness", "Sports Equipment", "Balls", "Bats", "Sportswear & Clothing", "Footwear", "Accessories"];

function ProductCard({ variants, add, wishlist, toggleWishlist, priority, editMode, shopId, onPatch, onDelete }: {
  variants: Product[];
  add: (product: Product) => void;
  wishlist: string[];
  toggleWishlist: (productId: string) => void;
  priority: boolean;
  editMode: boolean;
  shopId: string;
  onPatch: (productId: string, patch: Partial<Product>) => Promise<void>;
  onDelete: (productId: string) => Promise<void>;
}) {
  const [selectedId, setSelectedId] = useState(variants[0].id);
  const selected = variants.find((product) => product.id === selectedId) || variants[0];
  const wishlisted = wishlist.includes(selected.id);
  const [heartSpark, setHeartSpark] = useState<{ productId: string; key: number } | null>(null);
  const heartSparkKey = heartSpark?.productId === selected.id ? heartSpark.key : 0;
  const colors = [...new Set(variants.map((product) => product.color.trim()).filter(Boolean))].sort();
  const prices = [...new Set(variants.map((product) => Number(product.selling_price)))];

  const selectColor = (color: string) => {
    const sameColor = variants.filter((product) => product.color.trim() === color);
    setSelectedId((sameColor.find((product) => product.size.trim() === selected.size.trim())
      || sameColor.find((product) => product.stock > 0)
      || sameColor[0]).id);
  };

  return <article className="cs-product-card">
    <Link className="cs-product-card-link" href={productHref(selected)} aria-label={`View ${selected.name} details`} />
    <ProductGallery key={selected.color || selected.id} product={selected} variants={variants} priority={priority} />
    <button className={`cs-product-wishlist${wishlisted ? " active" : ""}`} type="button" aria-label={wishlisted ? `Remove ${selected.name} from wishlist` : `Add ${selected.name} to wishlist`} aria-pressed={wishlisted} onClick={(event) => {
      event.stopPropagation();
      toggleWishlist(selected.id);
      setHeartSpark(wishlisted ? null : (current) => ({ productId: selected.id, key: (current?.key || 0) + 1 }));
    }}>
      <span key={heartSparkKey} className={`cs-heart-icon${heartSparkKey ? " cs-heart-sparking" : ""}`}>{wishlisted ? "♥" : "♡"}</span>
      {heartSparkKey > 0 && <span key={`spark-${heartSparkKey}`} className="cs-heart-spark" aria-hidden="true">✦</span>}
    </button>
    <div className="cs-product-info">
      <span className="cs-category-tag">{selected.category || "Sports"}</span>
      <h3>{selected.name}</h3>
      <p className="cs-product-brand">{[selected.brand, selected.variant].filter(Boolean).join(" · ") || "City Sports collection"}</p>
      <div className="cs-product-color-dots" aria-label="Available colours">
        {colors.slice(0, 4).map((color) => <button key={color} type="button" className={selected.color.trim() === color ? "active" : ""} title={color} aria-label={`Show ${color}`} aria-pressed={selected.color.trim() === color} style={{ backgroundColor: color.toLowerCase() }} onClick={(event) => { event.stopPropagation(); selectColor(color); }} />)}
        {colors.length > 4 && <span>+{colors.length - 4}</span>}
      </div>
      <div className="cs-product-bottom">
        <div><strong>{prices.length > 1 ? `From ${money(Math.min(...prices))}` : money(Number(selected.selling_price))}</strong>
          <RatingSummary average={Number(selected.rating_average || 0)} count={Number(selected.rating_count || 0)} />
          {selected.stock > 0 ? <small>{selected.stock} available</small> : <small className="cs-out-stock">Out of stock</small>}
        </div>
        <button className="cs-add" type="button" disabled={selected.stock < 1} onClick={(event) => { event.stopPropagation(); add(selected); }}>
          {selected.stock > 0 ? "+ Add" : "Sold out"}
        </button>
      </div>
      {editMode && <AdminProductControls product={selected} shopId={shopId}
        onPatch={(product, patch) => onPatch(product.id, patch)}
        onDelete={(product) => onDelete(product.id)} />}
    </div>
  </article>;
}

export default function Marketplace({ section = null }: { section?: "sports" | "nutrition" | null }) {
  const [store, setStore] = useState<Store | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const { cart, wishlist, addToCart, storageError, toggleWishlist } = useCommerce();
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [brand, setBrand] = useState("All");
  const [size, setSize] = useState("All");
  const [page, setPage] = useState(1);
  const [retryKey, setRetryKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [quoteIndex, setQuoteIndex] = useState(0);
  const [editMode, setEditMode] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [toast, setToast] = useState("");
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [newProduct, setNewProduct] = useState({
    name: "",
    brand: "",
    section: (section || "sports") as "sports" | "nutrition",
    category: "",
    selling_price: "",
    stock: "",
  });

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        setLoading(true);
        setError("");
        const catalog = await loadMarketplaceCatalog({ refresh: retryKey > 0, cardsOnly: true });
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
  }, [retryKey]);

  useEffect(() => {
    const timer = window.setInterval(() => setQuoteIndex((index) => (index + 1) % 6), 4200);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const client = supabase;
    if (!client || !store?.id) {
      setIsOwner(false);
      return;
    }
    let cancelled = false;
    const checkOwner = async (userId?: string) => {
      if (!userId) {
        setIsOwner(false);
        return;
      }
      const { data: membership } = await client
        .from("memberships").select("role").eq("shop_id", store.id).eq("user_id", userId).eq("role", "owner").maybeSingle();
      if (cancelled) return;
      setIsOwner(!!membership);
      if (!membership) return;
      const { data: ownerProducts, error: ownerProductsError } = await client.rpc("list_shop_products_with_variants", { p_shop_id: store.id });
      if (cancelled) return;
      if (ownerProductsError) {
        setToast(`Hidden products could not be loaded: ${ownerProductsError.message}`);
        return;
      }
      const ownerRows = (ownerProducts || []) as Product[];
      setProducts((current) => {
        const byId = new Map(current.map((product) => [product.id, product]));
        for (const product of ownerRows) byId.set(product.id, { ...product, ...byId.get(product.id) });
        return [...byId.values()];
      });
    };
    void client.auth.getSession().then(({ data }) => checkOwner(data.session?.user.id));
    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      void checkOwner(session?.user.id);
    });
    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
    };
  }, [store?.id]);

  const sectionProducts = useMemo(
    () => (section ? products.filter((product) => product.section === section) : products)
      .filter((product) => product.active || (isOwner && editMode)),
    [products, section, isOwner, editMode],
  );
  const categories = useMemo(() => [...new Set(sectionProducts.map((p) => p.category.trim() || "Other"))].sort(), [sectionProducts]);
  const brands = useMemo(() => [...new Set(sectionProducts.map((product) => product.brand.trim()).filter(Boolean))].sort(), [sectionProducts]);
  const sizes = useMemo(() => [...new Set(sectionProducts.map((product) => product.size.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), [sectionProducts]);
  const families = useMemo(() => {
    const grouped = new Map<string, Product[]>();
    for (const product of sectionProducts) {
      const key = product.product_id || [product.name, product.brand, product.category, product.variant].map((value) => value.trim().toLowerCase()).join("\u001f");
      grouped.set(key, [...(grouped.get(key) || []), product]);
    }
    return [...grouped.values()].map((variants) => variants.sort((a, b) => a.size.localeCompare(b.size) || a.color.localeCompare(b.color)));
  }, [sectionProducts]);
  const shown = useMemo(() => families.filter((variants) =>
    (category === "All" || (variants[0].category.trim() || "Other") === category) &&
    (brand === "All" || variants.some((product) => product.brand.trim() === brand)) &&
    (size === "All" || variants.some((product) => product.size.trim() === size)) &&
    variants.some((p) => `${p.name} ${p.description || ""} ${p.brand} ${p.category} ${p.variant} ${p.size} ${p.color}`.toLowerCase().includes(search.toLowerCase()))
  ), [families, category, brand, size, search]);
  const pageSize = 24;
  const pageCount = Math.max(1, Math.ceil(shown.length / pageSize));
  const visible = shown.slice((page - 1) * pageSize, page * pageSize);
  useEffect(() => { setPage(1); }, [category, brand, size, search, section]);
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

  const ownerHeaders = async () => {
    if (!supabase) throw new Error("Supabase configuration is missing.");
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error || !session) throw new Error("Sign in again.");
    return { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" };
  };

  const patchProduct = async (productId: string, patch: Partial<Product>) => {
    if (!store) throw new Error("Store is not loaded.");
    const previous = products;
    const target = products.find((product) => product.id === productId);
    const parentId = target?.product_id || productId;
    const sharedPatch = "name" in patch || "category" in patch || "section" in patch || "active" in patch;
    setProducts((current) => current.map((product) =>
      product.id === productId || (sharedPatch && (product.product_id || product.id) === parentId)
        ? { ...product, ...patch }
        : product));
    try {
      const response = await fetch("/api/admin/products", {
        method: "PATCH",
        headers: await ownerHeaders(),
        body: JSON.stringify({ id: productId, shopId: store.id, ...patch }),
      });
      const result: unknown = await response.json();
      if (!response.ok) throw new Error(result && typeof result === "object" && "error" in result && typeof result.error === "string" ? result.error : "Save failed.");
      invalidateMarketplaceCatalog();
      setToast("Saved.");
    } catch (error) {
      setProducts(previous);
      setToast(error instanceof Error ? error.message : "Save failed.");
    }
  };

  const deleteProduct = async (productId: string) => {
    if (!store) throw new Error("Store is not loaded.");
    const previous = products;
    const parentId = products.find((product) => product.id === productId)?.product_id || productId;
    setProducts((current) => current.filter((product) => (product.product_id || product.id) !== parentId));
    try {
      const response = await fetch("/api/admin/products", {
        method: "DELETE",
        headers: await ownerHeaders(),
        body: JSON.stringify({ id: productId, shopId: store.id }),
      });
      if (!response.ok) throw new Error("Delete failed.");
      invalidateMarketplaceCatalog();
      setToast("Product archived.");
    } catch (error) {
      setProducts(previous);
      setToast(error instanceof Error ? error.message : "Delete failed.");
    }
  };

  const createProduct = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!store) return;
    try {
      const response = await fetch("/api/admin/products", {
        method: "POST",
        headers: await ownerHeaders(),
        body: JSON.stringify({
          shopId: store.id,
          name: newProduct.name,
          brand: newProduct.brand,
          section: newProduct.section,
          category: newProduct.category,
          selling_price: Number(newProduct.selling_price),
          stock: Number(newProduct.stock),
        }),
      });
      const result = await response.json() as { error?: string; product?: Product };
      if (!response.ok || !result.product) throw new Error(result.error || "Product could not be added.");
      invalidateMarketplaceCatalog();
      setProducts((current) => [...current, result.product!]);
      setToast("Product added.");
      setShowAddProduct(false);
      setNewProduct({
        name: "",
        brand: "",
        section: section || "sports",
        category: "",
        selling_price: "",
        stock: "",
      });
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Product could not be added.");
    }
  };

  const reorder = async (reorderedIds: string[]) => {
    if (!store || !section) return;
    const previous = products;
    const rank = new Map(reorderedIds.map((id, index) => [id, index * 10]));
    setProducts((current) => current.map((product) => {
      const productId = product.product_id || product.id;
      return rank.has(productId) ? { ...product, sort_order: rank.get(productId) || 0 } : product;
    }));
    try {
      const response = await fetch("/api/admin/products/reorder", {
        method: "PATCH",
        headers: await ownerHeaders(),
        body: JSON.stringify({ shopId: store.id, section, category: category === "All" ? undefined : category, ids: reorderedIds }),
      });
      if (!response.ok) throw new Error("Order save failed.");
      invalidateMarketplaceCatalog();
      setToast("Order saved.");
    } catch (error) {
      setProducts(previous);
      setToast(error instanceof Error ? error.message : "Order save failed.");
    }
  };
  const newProductCategories = newProduct.section === "nutrition"
    ? nutritionProductCategories
    : [...new Set([...sportsProductCategories, ...products.filter((product) => product.section === "sports").map((product) => product.category.trim()).filter(Boolean)])].sort();

  return <main className="marketplace city-sports" onPointerMove={(event) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty("--spot-x", `${event.clientX - bounds.left}px`);
    event.currentTarget.style.setProperty("--spot-y", `${event.clientY - bounds.top}px`);
  }}>
    <div className="cs-ambient" aria-hidden="true"><span className="cs-blob cs-blob-one" /><span className="cs-blob cs-blob-two" /><span className="cs-blob cs-blob-three" /></div>
    {isOwner && <button type="button" className={`cs-edit-toggle${editMode ? " active" : ""}`} onClick={() => setEditMode((current) => !current)}>{editMode ? "✓ Edit Mode" : "Edit Mode"}</button>}
    {toast && <button type="button" className="cs-toast" onClick={() => setToast("")}>{toast}</button>}
    <header className="cs-header">
      <div className="cs-nav">
        <a className="cs-logo" href="#top"><span className="cs-logo-mark">🏆</span><b>CITY <em>SPORTS</em></b></a>
        <nav className="cs-nav-links" aria-label="Main navigation">
          <Link href="/sports" className={section === "sports" ? "active" : ""}>Sports</Link>
          <Link href="/nutrition" className={section === "nutrition" ? "active" : ""}>Nutrition</Link>
          <a href="#shop">Gear</a><Link href="/cart#wishlist">Wishlist ({wishlist.length})</Link><a href="#location">Location</a><a href="#how">How to order</a><a href="#about">About</a><a href="#faq">FAQ</a><a href="#contact">Contact</a>
        </nav>
        <div className="cs-header-actions">
          <CustomerAccountMenu />
          <Link className="cs-header-cart" href="/cart" aria-label={`Open cart, ${itemCount} items`}>🛒 <span>{itemCount}</span></Link>
        </div>
      </div>
    </header>

    <section className="cs-hero" id="top">
      <div className="cs-hero-copy">
        <span className="cs-tag">Premium sports gear · Online store</span>
        <h1>GEAR <em>UP.</em><br /><span>GAME</span> <em>ON.</em></h1>
        <p>Cricket, football, badminton, gym equipment aur sportswear — apna game upgrade karne ke liye sab ek jagah.</p>
        <div className="cs-cta-row">
          <a className="cs-cta" href="#shop">Shop now</a>
          {section === null && <>
            <Link className="cs-cta" href="/sports">Sports</Link>
            <Link className="cs-cta" href="/nutrition">Nutrition</Link>
          </>}
          <a className="cs-cta cs-cta-ghost" href="#how">How to order</a>
          {section === null && isOwner && editMode && <button type="button" className="cs-cta" onClick={() => setShowAddProduct(true)}>＋ Add product</button>}
        </div>
      </div>
      <div className="cs-hero-art" aria-hidden="true">
        <span className="cs-ring" /><span className="cs-ring cs-ring-two" /><span className="cs-disc">🏏</span>
        <span className="cs-orb cs-orb-one">⚽</span><span className="cs-orb cs-orb-two">🏸</span><span className="cs-orb cs-orb-three">🏀</span><span className="cs-orb cs-orb-four">🥊</span>
      </div>
    </section>

    {showAddProduct && <div className="cs-modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) setShowAddProduct(false);
    }}>
      <form className="cs-add-product-modal" onSubmit={(event) => void createProduct(event)} aria-label="Add product">
        <div className="cs-modal-heading"><div><small>Owner tools</small><h2>Add product</h2></div><button type="button" aria-label="Close" onClick={() => setShowAddProduct(false)}>×</button></div>
        <label>Product name<input required maxLength={120} value={newProduct.name} onChange={(event) => setNewProduct((current) => ({ ...current, name: event.target.value }))} /></label>
        <label>Brand<input maxLength={80} value={newProduct.brand} onChange={(event) => setNewProduct((current) => ({ ...current, brand: event.target.value }))} /></label>
        <label>Section<select value={newProduct.section} onChange={(event) => setNewProduct((current) => ({ ...current, section: event.target.value === "nutrition" ? "nutrition" : "sports", category: "" }))}>
          <option value="sports">Sports</option><option value="nutrition">Nutrition</option>
        </select></label>
        <label>Category<select required value={newProduct.category} onChange={(event) => setNewProduct((current) => ({ ...current, category: event.target.value }))}>
          <option value="">Select category</option>{newProductCategories.map((item) => <option key={item} value={item}>{item}</option>)}
        </select></label>
        <div className="cs-modal-row">
          <label>Selling price<input required type="number" min="0" step="0.01" value={newProduct.selling_price} onChange={(event) => setNewProduct((current) => ({ ...current, selling_price: event.target.value }))} /></label>
          <label>Opening stock<input required type="number" min="0" step="1" value={newProduct.stock} onChange={(event) => setNewProduct((current) => ({ ...current, stock: event.target.value }))} /></label>
        </div>
        <div className="cs-modal-actions"><button type="button" onClick={() => setShowAddProduct(false)}>Cancel</button><button type="submit">Add product</button></div>
      </form>
    </div>}

    <div className="cs-marquee" aria-hidden="true"><div>
      <span>🏏 CRICKET</span><span>⚽ FOOTBALL</span><span>🏸 BADMINTON</span><span>🏀 BASKETBALL</span><span>🏋️ GYM EQUIPMENT</span><span>👕 SPORTSWEAR</span><span>👟 SHOES</span>
      <span>🏏 CRICKET</span><span>⚽ FOOTBALL</span><span>🏸 BADMINTON</span><span>🏀 BASKETBALL</span><span>🏋️ GYM EQUIPMENT</span><span>👕 SPORTSWEAR</span><span>👟 SHOES</span>
    </div></div>

    <section className="cs-shop" id="shop">
      <div className="cs-section-title"><small>— The collection</small><h2>Choose your <span>gear</span></h2></div>
      <div className="cs-tools">
        <div className="cs-chips" aria-label="Filter by category">
          {loading
            ? Array.from({ length: 5 }, (_, index) => <span className="cs-skeleton-block cs-skeleton-chip" key={index} />)
            : ["All", ...categories].map((item) => <button key={item} type="button" className={`cs-chip ${category === item ? "active" : ""}`} onClick={() => { setCategory(item); setPage(1); }}>{item === "All" ? "🏆" : "🏅"} {item}</button>)}
        </div>
        {!loading && <div className="cs-filter-selects">
          <select aria-label="Filter by brand" value={brand} onChange={(event) => { setBrand(event.target.value); setPage(1); }}>
            <option value="All">All brands</option>{brands.map((item) => <option key={item}>{item}</option>)}
          </select>
          <select aria-label="Filter by size" value={size} onChange={(event) => { setSize(event.target.value); setPage(1); }}>
            <option value="All">All sizes</option>{sizes.map((item) => <option key={item}>{item}</option>)}
          </select>
          <input className="cs-search" aria-label="Search products" placeholder="🔍 Product search karo..." value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
        </div>}
      </div>
      {error && <p className="cs-message cs-error" role="alert">{error} <button type="button" onClick={() => setRetryKey((key) => key + 1)}>Retry</button></p>}
      {storageError && <p className="cs-message cs-error" role="alert">{storageError}</p>}
      {loading ? <div className="cs-product-grid cs-skeleton-grid" role="status" aria-label="Loading products" aria-busy="true">
        {Array.from({ length: 8 }, (_, index) => <ProductSkeleton key={index} />)}
      </div> : visible.length ? editMode && section
        ? <AdminSortableGrid groups={visible} onReorder={(ids) => void reorder(ids)} renderItem={(variants, index) =>
          <ProductCard variants={variants} add={add} wishlist={wishlist} toggleWishlist={toggleWishlist} priority={(page - 1) * pageSize + index === 0} editMode={editMode} shopId={store?.id || ""} onPatch={patchProduct} onDelete={deleteProduct} />}
        />
        : <div className="cs-product-grid">
          {visible.map((variants, index) => <ProductCard key={variants[0].product_id || variants[0].id} variants={variants} add={add} wishlist={wishlist} toggleWishlist={toggleWishlist} priority={(page - 1) * pageSize + index === 0} editMode={editMode} shopId={store?.id || ""} onPatch={patchProduct} onDelete={deleteProduct} />)}
        </div>
        : <div className="cs-empty">{sectionProducts.length ? "😕 Koi product nahi mila." : "No products are currently available."}</div>}
      {!loading && pageCount > 1 && <div className="cs-pagination" aria-label="Product pages">
        <button type="button" disabled={page === 1} onClick={() => { setPage((current) => current - 1); document.getElementById("shop")?.scrollIntoView({ behavior: "smooth" }); }}>Previous</button>
        <span>Page {page} of {pageCount}</span>
        <button type="button" disabled={page === pageCount} onClick={() => { setPage((current) => current + 1); document.getElementById("shop")?.scrollIntoView({ behavior: "smooth" }); }}>Next</button>
      </div>}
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
        <details><summary>Can I choose a size or colour?</summary><div className="cs-answer">If a product has variants, open its product page to choose an available size or colour.</div></details>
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
