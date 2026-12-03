"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { isCloudinaryImageUrl, optimizedProductImageUrl } from "@/lib/product-image";
import { useCommerce } from "@/components/CommerceProvider";
import CartQuantityControl from "@/components/CartQuantityControl";
import ProductPrice from "@/components/ProductPrice";
import InstallAppButton from "@/components/InstallAppButton";
import {
  DEFAULT_HOME_SETTINGS,
  invalidateMarketplaceCatalog,
  loadMarketplaceCatalog,
  normalizeHomeSettings,
  type HomeFacetType,
  type HomeSection,
  type HomeSettings,
  type Product,
  type Store,
} from "@/lib/marketplace";
import { productHref } from "@/lib/product-slug";
import { catalogFacetLabels, facetKey, facetSlug } from "@/lib/catalog-facets";
import { supabase } from "@/lib/supabase";
import CustomerAccountMenu from "@/components/CustomerAccountMenu";

const AdminProductControls = dynamic(() => import("@/components/AdminProductControls"), { ssr: false });
const AdminSortableGrid = dynamic(() => import("@/components/AdminSortableGrid"), { ssr: false });
const HomePageEditor = dynamic(() => import("@/components/HomePageEditor"), { ssr: false });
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
  const [touchStart, setTouchStart] = useState<number | null>(null);
  const endSwipe = (touchEnd: number) => {
    if (touchStart === null) return;
    const distance = touchEnd - touchStart;
    if (images.length > 1 && Math.abs(distance) > 48) {
      setSelected((current) => (current + (distance > 0 ? -1 : 1) + images.length) % images.length);
    }
    setTouchStart(null);
  };

  if (!selectedImage) return <div className="product-gallery">
    <div className="product-placeholder cs-branded-placeholder"><span>🏆</span><b>CITY <em>SPORTS</em></b></div>
  </div>;
  return <div className="product-gallery"
    onTouchStart={(event) => setTouchStart(event.touches[0]?.clientX ?? null)}
    onTouchEnd={(event) => endSwipe(event.changedTouches[0]?.clientX ?? 0)}>
    {!imageLoaded && <div className="cs-product-image-placeholder" aria-hidden="true"><span>🏆</span><b>CITY <em>SPORTS</em></b></div>}
    <Image
      className="product-image"
      src={selectedImage}
      loader={({ src, width }) => optimizedProductImageUrl(src, width)}
      unoptimized={!isCloudinaryImageUrl(selectedImage)}
      alt={product.name}
      loading={priority ? "eager" : "lazy"}
      priority={priority}
      decoding="async"
      width={400}
      height={400}
      sizes="(max-width: 600px) 50vw, (max-width: 1000px) 33vw, 25vw"
      style={{ opacity: imageLoaded ? 1 : 0 }}
      onLoad={() => setLoadedImage(selectedImage)}
    />
    {images.length > 1 && <div className="product-thumbnails" aria-label={`${product.name} photos`}>
      {images.slice(0, 8).map((image, index) => <button
        key={image}
        type="button"
        className={index === selected ? "active" : ""}
        aria-label={`Show photo ${index + 1} of ${product.name}`}
        aria-pressed={index === selected}
        onClick={() => setSelected(index)}
      ><Image
        src={image}
        loader={({ src, width }) => optimizedProductImageUrl(src, width)}
        alt=""
        loading="lazy"
        width={160}
        height={160}
        sizes="36px"
      /></button>)}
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

const categoryIcons: Record<string, string> = {
  all: "🛍️",
  "bcaa / eaa": "🧪",
  basketball: "🏀",
  badminton: "🏸",
  creatine: "💪",
  cricket: "🏏",
  "cricket ball": "🔴",
  "cricket bat": "🏏",
  "cricket shoes": "👟",
  football: "⚽",
  "gym & fitness": "🏋️",
  "mass gainer": "🥤",
  "omega-3": "💊",
  "plant protein": "🌱",
  "pre-workout": "⚡",
  tennis: "🎾",
  vitamins: "💊",
  "whey protein": "🥛",
  herbal: "🌿",
  "sports equipment": "🏟️",
  "sportswear & clothing": "👕",
  footwear: "👟",
  accessories: "🎒",
  balls: "⚽",
  bats: "🏏",
};

function categoryIcon(category: string) {
  return categoryIcons[category.trim().toLowerCase()] || "🛍️";
}

function sortFacetsByProductOrder(
  facets: ReturnType<typeof catalogFacetLabels>,
  products: Product[],
  facet: "brand" | "category",
) {
  const firstProductOrder = new Map<string, number>();
  for (const product of products) {
    const key = facetKey(product[facet] || "");
    if (!key) continue;
    const current = firstProductOrder.get(key);
    if (current === undefined || product.sort_order < current) firstProductOrder.set(key, product.sort_order);
  }
  return [...facets].sort((a, b) =>
    (firstProductOrder.get(a.key) ?? Number.MAX_SAFE_INTEGER)
    - (firstProductOrder.get(b.key) ?? Number.MAX_SAFE_INTEGER)
    || a.label.localeCompare(b.label),
  );
}

function ProductCard({ variants, catalog, brands, categories, wishlist, toggleWishlist, priority, editMode, shopId, onPatch, onDelete }: {
  variants: Product[];
  catalog: Product[];
  brands: ReturnType<typeof catalogFacetLabels>;
  categories: ReturnType<typeof catalogFacetLabels>;
  wishlist: string[];
  toggleWishlist: (productId: string) => void;
  priority: boolean;
  editMode: boolean;
  shopId: string;
  onPatch: (productId: string, patch: Partial<Product>, persisted?: boolean, sharedColor?: boolean) => Promise<void>;
  onDelete: (productId: string) => Promise<void>;
}) {
  const [selectedId, setSelectedId] = useState(variants[0].id);
  const selected = variants.find((product) => product.id === selectedId) || variants[0];
  const wishlisted = wishlist.includes(selected.id);
  const [sparkKey, setSparkKey] = useState(0);
  const colors = [...new Set(variants.map((product) => product.color.trim()).filter(Boolean))].sort();
  const prices = [...new Set(variants.map((product) => Number(product.selling_price)))];
  const lowestPriceVariant = variants.reduce((lowest, product) =>
    Number(product.selling_price) < Number(lowest.selling_price) ? product : lowest, variants[0]);
  const displayPrice = prices.length > 1 ? lowestPriceVariant : selected;
  const displayBrand = brands.find((item) => item.key === facetKey(selected.brand))?.label || selected.brand;
  const displayCategory = categories.find((item) => item.key === facetKey(selected.category))?.label || selected.category;

  const selectColor = (color: string) => {
    const sameColor = variants.filter((product) => product.color.trim() === color);
    setSelectedId((sameColor.find((product) => product.size.trim() === selected.size.trim())
      || sameColor.find((product) => product.stock > 0)
      || sameColor[0]).id);
  };

  return <article className="cs-product-card">
    <Link className="cs-product-card-link" href={productHref(selected, catalog)} aria-label={`View ${selected.name} details`} />
    <ProductGallery key={selected.color || selected.id} product={selected} variants={variants} priority={priority} />
    <button className={`cs-product-wishlist${wishlisted ? " active" : ""}`} type="button" aria-label={wishlisted ? `Remove ${selected.name} from wishlist` : `Add ${selected.name} to wishlist`} aria-pressed={wishlisted} onClick={(event) => {
      event.stopPropagation();
      toggleWishlist(selected.id);
      if (!wishlisted) setSparkKey((key) => key + 1);
    }}>
      <span className="cs-heart-icon">{wishlisted ? "♥" : "♡"}</span>
      {sparkKey > 0 && <span key={sparkKey} className="cs-heart-spark" aria-hidden="true">✦</span>}
    </button>
    <div className="cs-product-info">
      <span className="cs-category-tag">{displayCategory || "Sports"}</span>
      <h3>{selected.name}</h3>
      <p className="cs-product-brand">{[displayBrand, selected.variant].filter(Boolean).join(" · ") || "City Sports collection"}</p>
      {selected.description.trim() && <p className="cs-card-description">{selected.description.trim()}</p>}
      {colors.length > 0 && <div className="cs-product-color-dots" aria-label="Available colours">
        {colors.slice(0, 4).map((color) => <button key={color} type="button" className={selected.color.trim() === color ? "active" : ""} title={color} aria-label={`Show ${color}`} aria-pressed={selected.color.trim() === color} style={{ backgroundColor: color.toLowerCase() }} onClick={(event) => { event.stopPropagation(); selectColor(color); }} />)}
        {colors.length > 4 && <span>+{colors.length - 4}</span>}
      </div>}
        {editMode && variants.length > 1 && <label className="cs-admin-variant-select">Edit variant
          <select value={selected.id} onChange={(event) => setSelectedId(event.target.value)}>
            {variants.map((variant) => <option key={variant.id} value={variant.id}>{[variant.size, variant.color, variant.variant].filter(Boolean).join(" / ") || "Default variant"}</option>)}
          </select>
        </label>}
      <div className="cs-product-bottom">
        <div><ProductPrice price={Number(displayPrice.selling_price)} mrp={displayPrice.mrp} from={prices.length > 1} />
          <RatingSummary average={Number(selected.rating_average || 0)} count={Number(selected.rating_count || 0)} />
          {selected.stock > 0 ? <small>{selected.stock} available</small> : <small className="cs-out-stock">Out of stock</small>}
        </div>
        <CartQuantityControl productId={selected.id} productName={selected.name} stock={selected.stock} addLabel="+ Add" />
      </div>
      {editMode && <AdminProductControls product={selected} shopId={shopId}
        onPatch={(product, patch, persisted, sharedColor) => onPatch(product.id, patch, persisted, sharedColor)}
        onDelete={(product) => onDelete(product.id)} />}
    </div>
  </article>;
}

export default function Marketplace({
  section = null,
  mode = "catalog",
  initialBrand,
  initialCategory,
  initialStore,
  initialProducts,
}: {
  section?: "sports" | "nutrition" | null;
  mode?: "home" | "catalog";
  initialBrand?: string;
  initialCategory?: string;
  initialStore?: Store;
  initialProducts?: Product[];
}) {
  const [store, setStore] = useState<Store | null>(initialStore || null);
  const [homeSettings, setHomeSettings] = useState<HomeSettings>(() => normalizeHomeSettings(initialStore?.home_settings || DEFAULT_HOME_SETTINGS));
  const [products, setProducts] = useState<Product[]>(initialProducts || []);
  const { cart, wishlist, storageError, toggleWishlist } = useCommerce();
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState(initialCategory || "All");
  const [brand, setBrand] = useState(initialBrand || "All");
  const [size, setSize] = useState("All");
  const [sort, setSort] = useState<"default" | "price-low" | "price-high" | "newest" | "featured">("default");
  const [urlReady, setUrlReady] = useState(false);
  const [page, setPage] = useState(1);
  const [retryKey, setRetryKey] = useState(0);
  const [loading, setLoading] = useState(!initialProducts);
  const [quoteIndex, setQuoteIndex] = useState(0);
  const [editMode, setEditMode] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [toast, setToast] = useState("");
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [heroImageIndex, setHeroImageIndex] = useState(0);
  const [savingHomeSettings, setSavingHomeSettings] = useState(false);
  const [newProduct, setNewProduct] = useState({
    name: "",
    brand: "",
    section: (section || "sports") as "sports" | "nutrition",
    category: "",
    selling_price: "",
    mrp: "",
    stock: "",
  });

  useEffect(() => {
    if (initialProducts && retryKey === 0) {
      setStore(initialStore || null);
      setHomeSettings(normalizeHomeSettings(initialStore?.home_settings));
      setProducts(initialProducts);
      setLoading(false);
      return;
    }
    let cancelled = false;

    async function load() {
      try {
        setLoading(true);
        setError("");
        const catalog = await loadMarketplaceCatalog({ refresh: retryKey > 0, cardsOnly: true });
        if (cancelled) return;
        setStore(catalog.store);
        setHomeSettings(normalizeHomeSettings(catalog.store.home_settings));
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
  }, [retryKey, initialProducts, initialStore]);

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
    const checkOwner = async (session: { access_token: string; user: { id: string } } | null) => {
      setIsOwner(false);
      if (!session) {
        return;
      }
      let ownerResponse: Response;
      try {
        ownerResponse = await fetch(`/api/admin/owner-check?shopId=${encodeURIComponent(store.id)}`, {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: "no-store",
        });
      } catch {
        if (!cancelled) setToast("Owner access could not be verified. Reload and retry.");
        return;
      }
      if (cancelled) return;
      if (!ownerResponse.ok) {
        setIsOwner(false);
        if (ownerResponse.status !== 401 && ownerResponse.status !== 403) {
          setToast("Owner access could not be verified.");
        }
        return;
      }
      setIsOwner(true);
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
    void client.auth.getSession().then(({ data }) => checkOwner(data.session));
    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      void checkOwner(session);
    });
    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
    };
  }, [store?.id]);

  useEffect(() => {
    if (!isOwner) {
      setEditMode(false);
      setShowAddProduct(false);
    }
  }, [isOwner]);

  const sectionProducts = useMemo(
    () => (section ? products.filter((product) => product.section === section) : products)
      .filter((product) => product.active || (isOwner && editMode)),
    [products, section, isOwner, editMode],
  );
  const categories = useMemo(() => catalogFacetLabels(sectionProducts, "category"), [sectionProducts]);
  const brands = useMemo(() => catalogFacetLabels(sectionProducts, "brand"), [sectionProducts]);
  const sizes = useMemo(() => [...new Set(sectionProducts.map((product) => product.size.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), [sectionProducts]);
  const families = useMemo(() => {
    const grouped = new Map<string, Product[]>();
    for (const product of sectionProducts) {
      const key = product.product_id || [product.name, product.brand, product.category, product.variant].map((value) => value.trim().toLowerCase()).join("\u001f");
      grouped.set(key, [...(grouped.get(key) || []), product]);
    }
    return [...grouped.values()]
      .map((variants) => variants.sort((a, b) => a.size.localeCompare(b.size) || a.color.localeCompare(b.color)))
      .sort((a, b) => Math.min(...a.map((item) => item.sort_order)) - Math.min(...b.map((item) => item.sort_order)));
  }, [sectionProducts]);
  const shown = useMemo(() => {
    const matched = families.filter((variants) =>
    (category === "All" || variants.some((product) => facetKey(product.category) === facetKey(category))) &&
    (brand === "All" || variants.some((product) => facetKey(product.brand) === facetKey(brand))) &&
    (size === "All" || variants.some((product) => product.size.trim() === size)) &&
    variants.some((p) => `${p.name} ${p.description || ""} ${p.brand} ${p.category} ${p.variant} ${p.size} ${p.color}`.toLowerCase().includes(search.trim().toLowerCase()))
    );
    return matched.sort((a, b) => {
      const aOrder = Math.min(...a.map((product) => product.sort_order));
      const bOrder = Math.min(...b.map((product) => product.sort_order));
      if (sort === "price-low") return Math.min(...a.map((product) => product.selling_price)) - Math.min(...b.map((product) => product.selling_price));
      if (sort === "price-high") return Math.max(...b.map((product) => product.selling_price)) - Math.max(...a.map((product) => product.selling_price));
      if (sort === "newest") {
        const newestA = Math.max(...a.map((product) => Date.parse(product.created_at || "") || 0));
        const newestB = Math.max(...b.map((product) => Date.parse(product.created_at || "") || 0));
        return newestB - newestA || aOrder - bOrder;
      }
      if (sort === "featured") return Number(b.some((product) => product.featured)) - Number(a.some((product) => product.featured)) || aOrder - bOrder;
      return aOrder - bOrder;
    });
  }, [families, category, brand, size, search, sort]);
  const visible = shown.slice(0, page * 24);
  const hasMore = shown.length > visible.length;
  const brandSections = useMemo(() => {
    const grouped = new Map<string, Product[][]>();
    for (const variants of visible) {
      const rawBrand = variants.find((product) => product.brand.trim())?.brand || "Other products";
      const label = brands.find((item) => facetKey(item.label) === facetKey(rawBrand))?.label || rawBrand;
      grouped.set(label, [...(grouped.get(label) || []), variants]);
    }
    return [...grouped.entries()];
  }, [visible, brands]);
  const activeFamilies = useMemo(() => {
    const grouped = new Map<string, Product[]>();
    for (const product of products.filter((item) => item.active)) {
      const key = product.product_id || product.id;
      grouped.set(key, [...(grouped.get(key) || []), product]);
    }
    return [...grouped.values()];
  }, [products]);
  const homeBrands = useMemo(() => {
    const active = products.filter((product) => product.active);
    return sortFacetsByProductOrder(catalogFacetLabels(active, "brand"), active, "brand");
  }, [products]);
  const homeCategories = useMemo(() => {
    const active = products.filter((product) => product.active);
    return sortFacetsByProductOrder(catalogFacetLabels(active, "category"), active, "category");
  }, [products]);
  const homeBrandSections = useMemo(() => ([
    { section: "sports", label: "Sports" },
    { section: "nutrition", label: "Nutrition" },
  ] as const).map(({ section, label }) => {
    const families = activeFamilies
      .map((variants) => variants.filter((product) => product.section === section))
      .filter((variants) => variants.length > 0);
    const sectionProducts = families.flat();
    const facets = sortFacetsByProductOrder(catalogFacetLabels(sectionProducts, "brand"), sectionProducts, "brand");
    const savedOrder = new Map(homeSettings.facetOrder.brand[section].map((key, index) => [key, index]));
    const orderedFacets = [...facets].sort((left, right) =>
      (savedOrder.get(left.key) ?? Number.MAX_SAFE_INTEGER) - (savedOrder.get(right.key) ?? Number.MAX_SAFE_INTEGER));
    const groups = orderedFacets.map((facet) => ({
      facet,
      families: families
        .filter((variants) => variants.some((product) => facetKey(product.brand) === facet.key))
        .sort((left, right) => Math.min(...left.map((product) => product.sort_order)) - Math.min(...right.map((product) => product.sort_order)))
        .slice(0, 4),
    })).filter((group) => group.families.length > 0);
    return { section, label, groups };
  }), [activeFamilies, homeSettings.facetOrder.brand]);
  const homeCategorySections = useMemo(() => ([
    { section: "sports", label: "Sports" },
    { section: "nutrition", label: "Nutrition" },
  ] as const).map(({ section, label }) => {
    const families = activeFamilies
      .map((variants) => variants.filter((product) => product.section === section))
      .filter((variants) => variants.length > 0);
    const sectionProducts = families.flat();
    const facets = sortFacetsByProductOrder(catalogFacetLabels(sectionProducts, "category"), sectionProducts, "category");
    const savedOrder = new Map(homeSettings.facetOrder.category[section].map((key, index) => [key, index]));
    const orderedFacets = [...facets].sort((left, right) =>
      (savedOrder.get(left.key) ?? Number.MAX_SAFE_INTEGER) - (savedOrder.get(right.key) ?? Number.MAX_SAFE_INTEGER));
    const groups = orderedFacets.map((facet) => ({
      facet,
      families: families
        .filter((variants) => variants.some((product) => facetKey(product.category) === facet.key))
        .sort((left, right) => Math.min(...left.map((product) => product.sort_order)) - Math.min(...right.map((product) => product.sort_order)))
        .slice(0, 4),
    })).filter((group) => group.families.length > 0);
    return { section, label, groups };
  }), [activeFamilies, homeSettings.facetOrder.category]);
  const featuredFamilies = useMemo(
    () => activeFamilies
      .filter((variants) => variants.some((product) => product.featured))
      .sort((a, b) => Math.min(...a.map((item) => item.sort_order)) - Math.min(...b.map((item) => item.sort_order)))
      .slice(0, 6),
    [activeFamilies],
  );
  const homeDiscovery = mode === "home";
  const adminEditMode = isOwner && editMode;
  useEffect(() => {
    setHeroImageIndex((index) => Math.min(index, Math.max(homeSettings.hero.images.length - 1, 0)));
  }, [homeSettings.hero.images.length]);

  useEffect(() => {
    if (loading || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const requestedBrand = params.get("brand") || initialBrand || "";
    const requestedCategory = params.get("category") || initialCategory || "";
    const matchingBrand = brands.find((item) => facetKey(item.label) === facetKey(requestedBrand));
    const matchingCategory = categories.find((item) => facetKey(item.label) === facetKey(requestedCategory));
    setBrand(matchingBrand?.label || "All");
    setCategory(matchingCategory?.label || "All");
    const requestedSort = params.get("sort");
    if (requestedSort === "price-low" || requestedSort === "price-high" || requestedSort === "newest" || requestedSort === "featured") {
      setSort(requestedSort);
    }
    setSearch(params.get("q") || "");
    setUrlReady(true);
  }, [loading, brands, categories, initialBrand, initialCategory]);

  useEffect(() => {
    if (!urlReady || typeof window === "undefined" || homeDiscovery) return;
    const url = new URL(window.location.href);
    if (brand === "All") url.searchParams.delete("brand");
    else url.searchParams.set("brand", brand);
    if (category === "All") url.searchParams.delete("category");
    else url.searchParams.set("category", category);
    if (sort === "default") url.searchParams.delete("sort");
    else url.searchParams.set("sort", sort);
    if (search.trim()) url.searchParams.set("q", search.trim());
    else url.searchParams.delete("q");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, [urlReady, homeDiscovery, brand, category, sort, search]);
  const itemCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const quotes = [
    "AAJ KA PASINA, KAL KI JEET.",
    "RUKNA NAHI, JHUKNA NAHI.",
    "ROZ THODA BEHTAR BANO.",
    "JEETNE WALE ROZ MEHNAT KARTE HAIN.",
    "PEHLA KADAM HI SABSE BADA HAI.",
    "GEAR UP. GAME ON.",
  ];

  const ownerHeaders = async () => {
    if (!supabase) throw new Error("Supabase configuration is missing.");
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error || !session) throw new Error("Sign in again.");
    return { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" };
  };

  const persistHomeSettings = async (settings: HomeSettings) => {
    if (!store) throw new Error("Store is not loaded.");
    const previous = homeSettings;
    setHomeSettings(settings);
    setStore((current) => current ? { ...current, home_settings: settings } : current);
    setSavingHomeSettings(true);
    try {
      const response = await fetch("/api/admin/home-settings", {
        method: "PATCH",
        headers: await ownerHeaders(),
        body: JSON.stringify({ shopId: store.id, settings }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        const message = result && typeof result === "object" && "error" in result && typeof result.error === "string"
          ? result.error : "Homepage settings could not be saved.";
        throw new Error(message);
      }
      const saved = normalizeHomeSettings(result && typeof result === "object" && "settings" in result ? result.settings : settings);
      setHomeSettings(saved);
      setStore((current) => current ? { ...current, home_settings: saved } : current);
      invalidateMarketplaceCatalog();
    } catch (saveError) {
      setHomeSettings(previous);
      setStore((current) => current ? { ...current, home_settings: previous } : current);
      throw saveError instanceof Error ? saveError : new Error("Homepage settings could not be saved.");
    } finally {
      setSavingHomeSettings(false);
    }
  };

  const moveHomeFacet = async (type: HomeFacetType, facetSection: HomeSection, facetKeyValue: string, direction: -1 | 1) => {
    if (savingHomeSettings) return;
    const groups = type === "brand"
      ? homeBrandSections.find((item) => item.section === facetSection)?.groups || []
      : homeCategorySections.find((item) => item.section === facetSection)?.groups || [];
    const order = groups.map((group) => group.facet.key);
    const from = order.indexOf(facetKeyValue);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= order.length) return;
    [order[from], order[to]] = [order[to], order[from]];
    const next: HomeSettings = {
      ...homeSettings,
      facetOrder: {
        ...homeSettings.facetOrder,
        [type]: { ...homeSettings.facetOrder[type], [facetSection]: order },
      },
    };
    try {
      await persistHomeSettings(next);
      setToast("Homepage section order saved.");
    } catch (saveError) {
      setToast(saveError instanceof Error ? saveError.message : "Homepage section order could not be saved.");
    }
  };

  const patchProduct = async (productId: string, patch: Partial<Product>, persisted = false, sharedColor = false) => {
    if (!store) throw new Error("Store is not loaded.");
    const previous = products;
    const target = products.find((product) => product.id === productId);
    const parentId = target?.product_id || productId;
    const colorPatch = persisted && sharedColor && "image_gallery" in patch && target;
    const sharedPatch = "name" in patch || "brand" in patch || "category" in patch || "description" in patch
      || "section" in patch || "active" in patch || "featured" in patch || "sort_order" in patch;
    setProducts((current) => current.map((product) =>
      product.id === productId
        || (sharedPatch && (product.product_id || product.id) === parentId)
        || (colorPatch && (product.product_id || product.id) === parentId && product.color === target.color)
        ? { ...product, ...patch }
        : product));
    if (persisted) {
      invalidateMarketplaceCatalog();
      setToast("Saved.");
      return;
    }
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
      throw error instanceof Error ? error : new Error("Save failed.");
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
      throw error instanceof Error ? error : new Error("Delete failed.");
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
          mrp: newProduct.mrp ? Number(newProduct.mrp) : null,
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
        mrp: "",
        stock: "",
      });
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Product could not be added.");
    }
  };

  const reorder = async (reorderedIds: string[], brandFilter?: string) => {
    if (!store || !section) return;
    const previous = products;
    const reorderGroup = brandFilter
      ? brandSections.find(([name]) => facetKey(name) === facetKey(brandFilter))?.[1]
      : undefined;
    const startOrder = reorderGroup?.length
      ? Math.min(...reorderGroup.flatMap((variants) => variants.map((product) => product.sort_order)))
      : 0;
    const rank = new Map(reorderedIds.map((id, index) => [id, startOrder + index * 10]));
    setProducts((current) => current.map((product) => {
      const productId = product.product_id || product.id;
      return rank.has(productId) ? { ...product, sort_order: rank.get(productId) || 0 } : product;
    }));
    try {
      const response = await fetch("/api/admin/products/reorder", {
        method: "PATCH",
        headers: await ownerHeaders(),
        body: JSON.stringify({
          shopId: store.id,
          section,
          category: category === "All" ? undefined : category,
          brand: brandFilter,
          startOrder,
          ids: reorderedIds,
        }),
      });
      if (!response.ok) throw new Error("Order save failed.");
      invalidateMarketplaceCatalog();
      setToast("Order saved.");
    } catch (error) {
      setProducts(previous);
      setToast(error instanceof Error ? error.message : "Order save failed.");
    }
  };
  const reorderBrandSections = (sectionIndex: number, direction: -1 | 1) => {
    const targetIndex = sectionIndex + direction;
    if (targetIndex < 0 || targetIndex >= brandSections.length) return;
    const reorderedSections = [...brandSections];
    [reorderedSections[sectionIndex], reorderedSections[targetIndex]] = [reorderedSections[targetIndex], reorderedSections[sectionIndex]];
    const orderedIds = reorderedSections.flatMap(([, groups]) => groups.map((variants) => variants[0].product_id || variants[0].id));
    void reorder(orderedIds);
  };
  const newProductCategories = catalogFacetLabels(
    products.filter((product) => product.active && product.section === newProduct.section),
    "category",
  );
  const canReorder = Boolean(adminEditMode && section && !search.trim() && size === "All" && sort === "default" && !hasMore);

  return <main className="marketplace city-sports" onPointerMove={(event) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty("--spot-x", `${event.clientX - bounds.left}px`);
    event.currentTarget.style.setProperty("--spot-y", `${event.clientY - bounds.top}px`);
  }}>
    <div className="cs-ambient" aria-hidden="true"><span className="cs-blob cs-blob-one" /><span className="cs-blob cs-blob-two" /><span className="cs-blob cs-blob-three" /></div>
    {isOwner && editMode && <div className="cs-editing-banner" role="status"><span aria-hidden="true">✎</span> Editing catalog · changes are visible to customers after save</div>}
    {isOwner && <button type="button" className={`cs-edit-toggle${editMode ? " active" : ""}`} aria-pressed={editMode} onClick={() => setEditMode((current) => !current)}>
      <span aria-hidden="true">{editMode ? "✓" : "✎"}</span>{editMode ? "Editing" : "Edit mode"}
    </button>}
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
          <InstallAppButton />
          <CustomerAccountMenu shopId={store?.id || ""} />
          <Link className="cs-header-cart" href="/cart" aria-label={`Open cart, ${itemCount} items`}>🛒 <span>{itemCount}</span></Link>
        </div>
      </div>
    </header>

    <section className="cs-hero" id="top">
      <div className="cs-hero-copy">
        <span className="cs-tag">{homeDiscovery ? homeSettings.hero.eyebrow : "Premium sports gear · Online store"}</span>
        <h1>{initialBrand ? <>SHOP <em>{initialBrand}</em></> : initialCategory ? <>{initialCategory} <em>GEAR</em></> : homeDiscovery
          ? homeSettings.hero.title.split("\n").map((line, index) => <span key={`${index}-${line}`}>{index > 0 && <br />}{index === 0 ? <span className="cs-home-hero-title-line">{line}</span> : <em>{line}</em>}</span>)
          : <>GEAR <em>UP.</em><br /><span>GAME</span> <em>ON.</em></>}</h1>
        <p>{initialBrand
          ? `Browse ${initialBrand} products available at City Sports in Indore.`
          : initialCategory
            ? `Browse ${initialCategory} products, brands and available variants at City Sports.`
            : homeDiscovery ? homeSettings.hero.description : "Cricket, football, badminton, gym equipment aur sportswear — apna game upgrade karne ke liye sab ek jagah."}</p>
        <div className="cs-cta-row">
          <a className="cs-cta" href="#shop">Shop now</a>
          {section === null && <>
            <Link className="cs-cta" href="/sports">Sports</Link>
            <Link className="cs-cta" href="/nutrition">Nutrition</Link>
          </>}
          <a className="cs-cta cs-cta-ghost" href="#how">How to order</a>
          {section === null && adminEditMode && <button type="button" className="cs-cta" onClick={() => setShowAddProduct(true)}>＋ Add product</button>}
        </div>
      </div>
      <div className={`cs-hero-art${homeDiscovery && homeSettings.hero.images.length ? " has-image" : ""}`} aria-label={homeDiscovery && homeSettings.hero.images.length ? "Featured City Sports images" : undefined}>
        {homeDiscovery && homeSettings.hero.images.length ? <>
          <Image className="cs-home-hero-image" src={homeSettings.hero.images[heroImageIndex] || homeSettings.hero.images[0]} loader={({ src, width }) => optimizedProductImageUrl(src, width)} alt="City Sports featured gear" fill sizes="(max-width: 860px) 100vw, 45vw" priority />
          {homeSettings.hero.images.length > 1 && <div className="cs-home-hero-controls">
            <button type="button" aria-label="Previous hero image" onClick={() => setHeroImageIndex((index) => (index - 1 + homeSettings.hero.images.length) % homeSettings.hero.images.length)}>‹</button>
            <span>{heroImageIndex + 1} / {homeSettings.hero.images.length}</span>
            <button type="button" aria-label="Next hero image" onClick={() => setHeroImageIndex((index) => (index + 1) % homeSettings.hero.images.length)}>›</button>
          </div>}
        </> : <>
          <span className="cs-ring" /><span className="cs-ring cs-ring-two" /><span className="cs-disc">🏏</span>
          <span className="cs-orb cs-orb-one">⚽</span><span className="cs-orb cs-orb-two">🏸</span><span className="cs-orb cs-orb-three">🏀</span><span className="cs-orb cs-orb-four">🥊</span>
        </>}
      </div>
    </section>

    {homeDiscovery && adminEditMode && store && <HomePageEditor
      shopId={store.id}
      settings={homeSettings.hero}
      onSave={(hero) => persistHomeSettings({ ...homeSettings, hero })}
    />}

    {showAddProduct && adminEditMode && <div className="cs-modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) setShowAddProduct(false);
    }}>
      <form className="cs-add-product-modal" onSubmit={(event) => void createProduct(event)} aria-label="Add product">
        <div className="cs-modal-heading"><div><small>Owner tools</small><h2>Add product</h2></div><button type="button" aria-label="Close" onClick={() => setShowAddProduct(false)}>×</button></div>
        <label>Product name<input required maxLength={120} value={newProduct.name} onChange={(event) => setNewProduct((current) => ({ ...current, name: event.target.value }))} /></label>
        <label>Brand<input maxLength={80} value={newProduct.brand} onChange={(event) => setNewProduct((current) => ({ ...current, brand: event.target.value }))} /></label>
        <label>Section<select value={newProduct.section} onChange={(event) => setNewProduct((current) => ({ ...current, section: event.target.value === "nutrition" ? "nutrition" : "sports", category: "" }))}>
          <option value="sports">Sports</option><option value="nutrition">Nutrition</option>
        </select></label>
        <label>Category<input required maxLength={80} list="cs-product-categories" value={newProduct.category} onChange={(event) => setNewProduct((current) => ({ ...current, category: event.target.value }))} />
          <datalist id="cs-product-categories">{newProductCategories.map((item) => <option key={item.key} value={item.label} />)}</datalist>
        </label>
        <div className="cs-modal-row">
          <label>Selling price<input required type="number" min="0" step="0.01" value={newProduct.selling_price} onChange={(event) => setNewProduct((current) => ({ ...current, selling_price: event.target.value }))} /></label>
          <label>MRP / original price (optional)<input type="number" min={newProduct.selling_price || 0} step="0.01" value={newProduct.mrp} onChange={(event) => setNewProduct((current) => ({ ...current, mrp: event.target.value }))} /></label>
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
      <div className="cs-section-title"><small>— The collection</small><h2>{homeDiscovery ? <>Shop <span>Sports &amp; Nutrition</span></> : <>Choose your <span>gear</span></>}</h2></div>
      {error && <p className="cs-message cs-error" role="alert">{error} <button type="button" onClick={() => setRetryKey((key) => key + 1)}>Retry</button></p>}
      {storageError && <p className="cs-message cs-error" role="alert">{storageError}</p>}
      {homeDiscovery ? <>
        <section className="cs-discovery-section" aria-labelledby="shop-by-brand-heading">
          <div className="cs-discovery-heading"><h3 id="shop-by-brand-heading">Brands</h3></div>
          {loading ? <div className="cs-product-grid cs-skeleton-grid" role="status" aria-label="Loading brands and products" aria-busy="true">
            {Array.from({ length: 4 }, (_, index) => <ProductSkeleton key={index} />)}
          </div> : homeBrandSections.map(({ section: homeSection, label, groups }) => (
            <div className="cs-home-section-group" key={label}>
              <h4 className="cs-home-section-heading">{label}</h4>
              {groups.length ? groups.map(({ facet, families }, groupIndex) => (
                <div className="cs-home-facet-group" key={facet.key}>
                  <div className="cs-home-facet-group-heading"><h5>{facet.label}</h5><div className="cs-home-facet-actions">
                    <Link href={`/brand/${encodeURIComponent(facet.slug)}`}>Shop all</Link>
                    {adminEditMode && <span><button type="button" disabled={savingHomeSettings || groupIndex === 0} aria-label={`Move ${facet.label} brand up`} onClick={() => void moveHomeFacet("brand", homeSection, facet.key, -1)}>↑</button><button type="button" disabled={savingHomeSettings || groupIndex === groups.length - 1} aria-label={`Move ${facet.label} brand down`} onClick={() => void moveHomeFacet("brand", homeSection, facet.key, 1)}>↓</button></span>}
                  </div></div>
                  <div className="cs-product-grid cs-product-track">
                    {families.map((variants, index) => <ProductCard key={variants[0].product_id || variants[0].id} variants={variants} catalog={products} brands={homeBrands} categories={homeCategories} wishlist={wishlist} toggleWishlist={toggleWishlist} priority={label === "Sports" && groupIndex === 0 && index === 0} editMode={adminEditMode} shopId={store?.id || ""} onPatch={patchProduct} onDelete={deleteProduct} />)}
                  </div>
                </div>
              )) : <p className="cs-empty">No active {label.toLowerCase()} brands yet.</p>}
            </div>
          ))}
        </section>
        <section className="cs-discovery-section" aria-labelledby="shop-by-category-heading">
          <div className="cs-discovery-heading"><h3 id="shop-by-category-heading">Categories</h3></div>
          {loading ? <div className="cs-product-grid cs-skeleton-grid" role="status" aria-label="Loading categories and products" aria-busy="true">
            {Array.from({ length: 4 }, (_, index) => <ProductSkeleton key={index} />)}
          </div> : homeCategorySections.map(({ section: homeSection, label, groups }) => (
            <div className="cs-home-section-group" key={label}>
              <h4 className="cs-home-section-heading">{label}</h4>
              {groups.length ? groups.map(({ facet, families }, groupIndex) => (
                <div className="cs-home-facet-group" key={facet.key}>
                  <div className="cs-home-facet-group-heading"><h5><span aria-hidden="true">{categoryIcon(facet.label)}</span> {facet.label}</h5><div className="cs-home-facet-actions">
                    <Link href={`/category/${encodeURIComponent(facet.slug)}`}>Shop all</Link>
                    {adminEditMode && <span><button type="button" disabled={savingHomeSettings || groupIndex === 0} aria-label={`Move ${facet.label} category up`} onClick={() => void moveHomeFacet("category", homeSection, facet.key, -1)}>↑</button><button type="button" disabled={savingHomeSettings || groupIndex === groups.length - 1} aria-label={`Move ${facet.label} category down`} onClick={() => void moveHomeFacet("category", homeSection, facet.key, 1)}>↓</button></span>}
                  </div></div>
                  <div className="cs-product-grid cs-product-track">
                    {families.map((variants, index) => <ProductCard key={variants[0].product_id || variants[0].id} variants={variants} catalog={products} brands={homeBrands} categories={homeCategories} wishlist={wishlist} toggleWishlist={toggleWishlist} priority={label === "Sports" && groupIndex === 0 && index === 0} editMode={adminEditMode} shopId={store?.id || ""} onPatch={patchProduct} onDelete={deleteProduct} />)}
                  </div>
                </div>
              )) : <p className="cs-empty">No active {label.toLowerCase()} categories yet.</p>}
            </div>
          ))}
        </section>
        <section className="cs-discovery-section" aria-labelledby="featured-products-heading">
          <div className="cs-discovery-heading"><h3 id="featured-products-heading">Featured</h3><Link href="/sports">Browse all products</Link></div>
          {featuredFamilies.length ? <div className="cs-product-grid cs-product-track">
            {featuredFamilies.map((variants, index) => <ProductCard key={variants[0].product_id || variants[0].id} variants={variants} catalog={products} brands={homeBrands} categories={homeCategories} wishlist={wishlist} toggleWishlist={toggleWishlist} priority={index === 0} editMode={adminEditMode} shopId={store?.id || ""} onPatch={patchProduct} onDelete={deleteProduct} />)}
          </div> : <p className="cs-empty">{loading ? "Loading featured products…" : "Featured products will appear here when the store marks them featured."}</p>}
        </section>
      </> : <>
        {section && <div className="cs-tools cs-sticky-filters">
          <div className="cs-facet-filter">
            <span>Brand</span>
            <div className="cs-chips" aria-label="Filter by brand">
              {loading ? Array.from({ length: 5 }, (_, index) => <span className="cs-skeleton-block cs-skeleton-chip" key={index} />)
                : ["All", ...brands.map((item) => item.label)].map((item) => <button key={item} type="button" className={`cs-chip ${facetKey(brand) === facetKey(item) ? "active" : ""}`} onClick={() => { setBrand(item); setPage(1); }}>
                  {item === "All" ? "All brands" : item}
                </button>)}
            </div>
          </div>
          <div className="cs-facet-filter">
            <span>Category</span>
            <div className="cs-chips" aria-label="Filter by category">
              {loading ? Array.from({ length: 5 }, (_, index) => <span className="cs-skeleton-block cs-skeleton-chip" key={index} />)
                : ["All", ...categories.map((item) => item.label)].map((item) => <button key={item} type="button" className={`cs-chip ${facetKey(category) === facetKey(item) ? "active" : ""}`} onClick={() => { setCategory(item); setPage(1); }}>
                  {item === "All" ? "All categories" : `${categoryIcon(item)} ${item}`}
                </button>)}
            </div>
          </div>
          {!loading && <div className="cs-filter-selects">
            <select aria-label="Filter by size" value={size} onChange={(event) => { setSize(event.target.value); setPage(1); }}>
              <option value="All">All sizes</option>{sizes.map((item) => <option key={item}>{item}</option>)}
            </select>
            <select aria-label="Sort products" value={sort} onChange={(event) => { setSort(event.target.value as typeof sort); setPage(1); }}>
              <option value="default">Recommended</option><option value="featured">Featured</option>
              <option value="price-low">Price: low to high</option><option value="price-high">Price: high to low</option><option value="newest">Newest</option>
            </select>
            <input className="cs-search" aria-label="Search products" placeholder="🔍 Product search karo..." value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
          </div>}
        </div>}
        {loading ? <div className="cs-product-grid cs-skeleton-grid" role="status" aria-label="Loading products" aria-busy="true">
          {Array.from({ length: 8 }, (_, index) => <ProductSkeleton key={index} />)}
        </div> : brandSections.length ? <>
          {brandSections.map(([brandName, groups], groupIndex) => {
            const brandItem = brands.find((item) => facetKey(item.label) === facetKey(brandName));
            const firstIndex = visible.indexOf(groups[0]);
            return <section className="cs-brand-section" key={brandName}>
              <div className="cs-brand-section-heading"><h3>{brandItem
                ? <Link href={`/brand/${encodeURIComponent(brandItem.slug)}`}>{brandName}</Link>
                : brandName}</h3><span>{groups.length} {groups.length === 1 ? "product" : "products"}
                  {canReorder && brandSections.length > 1 && <span className="cs-section-order">
                    <button type="button" disabled={groupIndex === 0} aria-label={`Move ${brandName} section up`} onClick={() => reorderBrandSections(groupIndex, -1)}>↑</button>
                    <button type="button" disabled={groupIndex === brandSections.length - 1} aria-label={`Move ${brandName} section down`} onClick={() => reorderBrandSections(groupIndex, 1)}>↓</button>
                  </span>}
                </span></div>
              {canReorder ? <AdminSortableGrid groups={groups} onReorder={(ids) => void reorder(ids, brandName === "Other products" ? undefined : brandName)} renderItem={(variants, index) =>
                <ProductCard variants={variants} catalog={products} brands={brands} categories={categories} wishlist={wishlist} toggleWishlist={toggleWishlist} priority={groupIndex === 0 && index === 0} editMode={adminEditMode} shopId={store?.id || ""} onPatch={patchProduct} onDelete={deleteProduct} />}
              /> : <div className="cs-product-grid cs-product-track">
                {groups.map((variants, index) => <ProductCard key={variants[0].product_id || variants[0].id} variants={variants} catalog={products} brands={brands} categories={categories} wishlist={wishlist} toggleWishlist={toggleWishlist} priority={firstIndex === 0 && index === 0} editMode={adminEditMode} shopId={store?.id || ""} onPatch={patchProduct} onDelete={deleteProduct} />)}
              </div>}
            </section>;
          })}
          {hasMore && <div className="cs-load-more"><button type="button" onClick={() => setPage((current) => current + 1)}>Load more</button><span>Showing {visible.length} of {shown.length}</span></div>}
        </> : <div className="cs-empty">{sectionProducts.length ? "😕 Koi product nahi mila." : "No products are currently available."}</div>}
      </>}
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
        <article><span className="cs-step-number">02</span><span className="cs-step-icon">🛒</span><h3>Review your cart</h3><p>Check quantities and the total, then choose delivery or store pickup.</p></article>
        <article><span className="cs-step-number">03</span><span className="cs-step-icon">📍</span><h3>Enter your details</h3><p>Add your contact number and delivery address, with an optional map pin.</p></article>
        <article><span className="cs-step-number">04</span><span className="cs-step-icon">✅</span><h3>Stay updated</h3><p>The shop confirms stock and updates your order as it is prepared and delivered.</p></article>
      </div>
      <div className="cs-order-cta"><Link className="cs-cta" href="/cart">Open cart</Link><small>No online payment is collected at checkout.</small></div>
    </section>

    <section className="cs-section" id="about">
      <div className="cs-section-title"><small>— Our store</small><h2>About <span>City Sports</span></h2></div>
      <div className="cs-about-grid">
        <div className="cs-about-text">
          <p>Find sports and fitness products in one place. Browse the live collection, check available variants and place your order directly with the store.</p>
          <p>Whether you are choosing new equipment or looking for the right size, the store can help confirm the details before your order is finalized.</p>
          <p>The shop confirms product availability and keeps your order status up to date from confirmation through delivery or pickup.</p>
        </div>
        <div className="cs-stats">
          <div><b>{activeFamilies.length}</b><span>Products listed</span></div>
          <div><b>{homeCategories.length}</b><span>Categories</span></div>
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
          <div className="cs-contact-item"><span>☎️</span><div><h3>Phone</h3><a href="tel:+919131181848">+91 91311 81848</a></div></div>
          <div className="cs-contact-item"><span>✉️</span><div><h3>Email</h3><a href="mailto:hariomchoudhary0007@gmail.com">hariomchoudhary0007@gmail.com</a></div></div>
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
        <details open><summary>How do I place an order?</summary><div className="cs-answer">Add products to your cart, enter your contact details, and provide your full address for delivery or choose store pickup.</div></details>
        <details><summary>Is online payment collected?</summary><div className="cs-answer">No. Choose cash or UPI as your preference; pay directly to the shop when your order is delivered or collected.</div></details>
        <details><summary>Are the products in stock?</summary><div className="cs-answer">The catalog shows current stock information. The store confirms availability when processing your order.</div></details>
        <details><summary>Can I choose a size or colour?</summary><div className="cs-answer">If a product has variants, open its product page to choose an available size or colour.</div></details>
        <details><summary>What happens after I place my order?</summary><div className="cs-answer">The shop confirms stock, prepares your order and updates its status through delivery or store pickup. You can optionally allow location access to add a map pin.</div></details>
      </div>
    </section>

    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({
      "@context": "https://schema.org",
      "@type": "SportingGoodsStore",
      name: "City Sports",
      url: "https://citysports.vercel.app",
      telephone: "+91 91311 81848",
      email: "hariomchoudhary0007@gmail.com",
      address: {
        "@type": "PostalAddress",
        streetAddress: "B1, Prince Palace, AB Road, Janki Nagar, opposite Sky Heights, Navlakha",
        addressLocality: "Indore",
        addressRegion: "Madhya Pradesh",
        postalCode: "452001",
        addressCountry: "IN",
      },
      areaServed: "Indore",
    }).replace(/</g, "\\u003c") }} />
    <footer className="cs-footer">
      <b>CITY SPORTS</b>
      <p>Gear up. Game on.</p>
      <nav className="cs-legal-links" aria-label="Legal and company links">
        <Link href="/terms">Terms of use</Link><Link href="/privacy">Privacy</Link><Link href="/legal">Legal notice</Link><Link href="/company">Company</Link>
      </nav>
      <small>© {new Date().getFullYear()} City Sports. All rights reserved.</small>
    </footer>

  </main>;
}
