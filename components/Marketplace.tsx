"use client";

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { DndContext, DragEndEvent, KeyboardSensor, PointerSensor, TouchSensor, closestCenter, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { isCloudinaryImageUrl, optimizedProductImageUrl } from "@/lib/product-image";
import { useCommerce } from "@/components/CommerceProvider";
import { loadMarketplaceCatalog, money, productLabel, type Product, type Store } from "@/lib/marketplace";
import { productSlug } from "@/lib/product-slug";
import StoreMap from "@/components/StoreMap";
import { supabase } from "@/lib/supabase";
import CustomerAccountMenu from "@/components/CustomerAccountMenu";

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

function SortableProductCard({ id, children, enabled }: { id: string; children: ReactNode; enabled: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id, disabled: !enabled });
  const style = enabled ? { transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 20 : undefined } : undefined;
  return <div ref={setNodeRef} style={style} className={isDragging ? "cs-sortable-card dragging" : "cs-sortable-card"}>
    {enabled && <button type="button" className="cs-drag-handle" aria-label="Drag to reorder" {...attributes} {...listeners}>⠿</button>}
    {children}
  </div>;
}

async function compressProductImage(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Photo compression is not supported.");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Photo could not be prepared.")), "image/webp", 0.82);
  });
  return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".webp", { type: "image/webp" });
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
  const [editName, setEditName] = useState(selected.name);
  const [editPrice, setEditPrice] = useState(String(selected.selling_price));
  const [editStock, setEditStock] = useState(String(selected.stock));
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadPreview, setUploadPreview] = useState("");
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

  useEffect(() => {
    setEditName(selected.name);
    setEditPrice(String(selected.selling_price));
    setEditStock(String(selected.stock));
  }, [selected.id, selected.name, selected.selling_price, selected.stock]);

  const uploadPhoto = async (file: File) => {
    if (!supabase) throw new Error("Supabase configuration is missing.");
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error || !session) throw new Error("Sign in again before uploading.");
    const compressed = await compressProductImage(file);
    setUploadPreview(URL.createObjectURL(compressed));
    setUploadProgress(0);
    const form = new FormData();
    form.append("files", compressed);
    form.set("shopId", shopId);
    form.set("productId", selected.id);
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", "/api/cloudinary/product-image");
      xhr.setRequestHeader("Authorization", `Bearer ${session.access_token}`);
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) setUploadProgress(Math.round((event.loaded / event.total) * 100));
      };
      xhr.onload = () => {
        let result: { error?: string; imageGallery?: string[]; imageUrls?: string[] } = {};
        try { result = JSON.parse(xhr.responseText); } catch {}
        if (xhr.status >= 200 && xhr.status < 300) {
          const gallery = result.imageGallery || result.imageUrls || [];
          const image = gallery[0] || "";
          void onPatch(selected.id, { image_path: image || null, image_gallery: gallery }).finally(() => {
            setUploadProgress(null);
          });
          resolve();
        } else reject(new Error(result.error || "Photo upload failed."));
      };
      xhr.onerror = () => reject(new Error("Photo upload failed."));
      xhr.send(form);
    });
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
        <div><strong>{money(Number(selected.selling_price))}</strong>{selected.stock > 0 ? <small>{selected.stock} available</small> : <small className="cs-out-stock">Out of stock</small>}</div>
        <button className="cs-add" type="button" disabled={selected.stock < 1} onClick={() => add(selected)}>
          {selected.stock > 0 ? "+ Add" : "Sold out"}
        </button>
      </div>
      {editMode && <div className="cs-edit-controls">
        <label>Name<input value={editName} onChange={(event) => setEditName(event.target.value)} /></label>
        <label>Price<input type="number" min="0" step="0.01" value={editPrice} onChange={(event) => setEditPrice(event.target.value)} /></label>
        <label>Stock<input type="number" min="0" step="1" value={editStock} onChange={(event) => setEditStock(event.target.value)} /></label>
        <div className="cs-edit-actions">
          <button type="button" onClick={() => void onPatch(selected.id, { name: editName.trim(), selling_price: Number(editPrice), stock: Number(editStock) })}>Save</button>
          <button type="button" onClick={() => void onPatch(selected.id, { active: !selected.active })}>{selected.active ? "Hide" : "Show"}</button>
          <button type="button" className="danger" onClick={() => { if (confirm(`Delete ${selected.name}?`)) void onDelete(selected.id); }}>Delete</button>
        </div>
        <div className="cs-photo-actions">
          <label>Camera<input type="file" accept="image/*" capture="environment" onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadPhoto(file).catch((error) => alert(error instanceof Error ? error.message : "Photo upload failed.")); event.target.value = ""; }} /></label>
          <label>Gallery<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadPhoto(file).catch((error) => alert(error instanceof Error ? error.message : "Photo upload failed.")); event.target.value = ""; }} /></label>
        </div>
        {uploadProgress !== null && <div className="cs-upload-progress"><progress value={uploadProgress} max="100" />{uploadProgress}%{uploadPreview && <img src={uploadPreview} alt="Upload preview" />}</div>}
      </div>}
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
      if (!cancelled) setIsOwner(!!membership);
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
    () => section ? products.filter((product) => product.section === section) : products,
    [products, section],
  );
  const categories = useMemo(() => [...new Set(sectionProducts.map((p) => p.category.trim() || "Other"))].sort(), [sectionProducts]);
  const families = useMemo(() => {
    const grouped = new Map<string, Product[]>();
    for (const product of sectionProducts) {
      const key = [product.name, product.brand, product.category, product.variant].map((value) => value.trim().toLowerCase()).join("\u001f");
      grouped.set(key, [...(grouped.get(key) || []), product]);
    }
    return [...grouped.values()].map((variants) => variants.sort((a, b) => a.size.localeCompare(b.size) || a.color.localeCompare(b.color)));
  }, [sectionProducts]);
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
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 450, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const ownerHeaders = async () => {
    if (!supabase) throw new Error("Supabase configuration is missing.");
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error || !session) throw new Error("Sign in again.");
    return { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" };
  };

  const patchProduct = async (productId: string, patch: Partial<Product>) => {
    if (!store) throw new Error("Store is not loaded.");
    const previous = products;
    setProducts((current) => current.map((product) => product.id === productId ? { ...product, ...patch } : product));
    try {
      const response = await fetch("/api/admin/products", {
        method: "PATCH",
        headers: await ownerHeaders(),
        body: JSON.stringify({ id: productId, shopId: store.id, ...patch }),
      });
      const result: unknown = await response.json();
      if (!response.ok) throw new Error(result && typeof result === "object" && "error" in result && typeof result.error === "string" ? result.error : "Save failed.");
      setToast("Saved.");
    } catch (error) {
      setProducts(previous);
      setToast(error instanceof Error ? error.message : "Save failed.");
    }
  };

  const deleteProduct = async (productId: string) => {
    if (!store) throw new Error("Store is not loaded.");
    const previous = products;
    setProducts((current) => current.filter((product) => product.id !== productId));
    try {
      const response = await fetch("/api/admin/products", {
        method: "DELETE",
        headers: await ownerHeaders(),
        body: JSON.stringify({ id: productId, shopId: store.id }),
      });
      if (!response.ok) throw new Error("Delete failed.");
      setToast("Product deleted.");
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

  const reorder = async (event: DragEndEvent) => {
    if (!store || !section || event.active.id === event.over?.id) return;
    const visibleIds = shown.map((variants) => variants[0].id);
    const oldIndex = visibleIds.indexOf(String(event.active.id));
    const newIndex = visibleIds.indexOf(String(event.over?.id));
    if (oldIndex < 0 || newIndex < 0) return;
    const reorderedFamilies = arrayMove(shown, oldIndex, newIndex);
    const reorderedIds = reorderedFamilies.map((variants) => variants[0].id);
    const rank = new Map(reorderedIds.map((id, index) => [id, index * 10]));
    setProducts((current) => current.map((product) => rank.has(product.id) ? { ...product, sort_order: rank.get(product.id) || 0 } : product));
    try {
      const response = await fetch("/api/admin/products/reorder", {
        method: "PATCH",
        headers: await ownerHeaders(),
        body: JSON.stringify({ shopId: store.id, section, category: category === "All" ? undefined : category, ids: reorderedIds }),
      });
      if (!response.ok) throw new Error("Order save failed.");
      setToast("Order saved.");
    } catch (error) {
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
          <a className="cs-cta cs-cta-ghost" href="#how">How to order</a>
        </div>
      </div>
      <div className="cs-hero-art" aria-hidden="true">
        <span className="cs-ring" /><span className="cs-ring cs-ring-two" /><span className="cs-disc">🏏</span>
        <span className="cs-orb cs-orb-one">⚽</span><span className="cs-orb cs-orb-two">🏸</span><span className="cs-orb cs-orb-three">🏀</span><span className="cs-orb cs-orb-four">🥊</span>
      </div>
    </section>

    <div className="cs-section-switcher" aria-label="Shop section">
      <Link href="/sports" className={section === "sports" ? "active" : ""}>🏆 Sports</Link>
      <Link href="/nutrition" className={section === "nutrition" ? "active" : ""}>💪 Nutrition</Link>
      {isOwner && editMode && <button type="button" className="cs-add-product-button" onClick={() => setShowAddProduct(true)}>＋ Add product</button>}
    </div>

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
          {["All", ...categories].map((item) => <button key={item} type="button" className={`cs-chip ${category === item ? "active" : ""}`} onClick={() => setCategory(item)}>{item === "All" ? "🏆" : "🏅"} {item}</button>)}
        </div>
        <input className="cs-search" aria-label="Search products" placeholder="🔍 Product search karo..." value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>
      {error && <p className="cs-message cs-error" role="alert">{error}</p>}
      {storageError && <p className="cs-message cs-error" role="alert">{storageError}</p>}
      {loading ? <div className="cs-product-grid cs-skeleton-grid" role="status" aria-label="Loading products" aria-busy="true">
        {Array.from({ length: 6 }, (_, index) => <ProductSkeleton key={index} />)}
      </div> : shown.length ? <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={(event) => void reorder(event)}>
        <SortableContext items={shown.map((variants) => variants[0].id)} strategy={verticalListSortingStrategy}>
          <div className="cs-product-grid">
            {shown.map((variants, index) => <SortableProductCard key={variants[0].id} id={variants[0].id} enabled={editMode && !!section}>
              <ProductCard variants={variants} add={add} wishlist={wishlist} toggleWishlist={toggleWishlist} priority={index === 0} editMode={editMode} shopId={store?.id || ""} onPatch={patchProduct} onDelete={deleteProduct} />
            </SortableProductCard>)}
          </div>
        </SortableContext>
      </DndContext> : <div className="cs-empty">{sectionProducts.length ? "😕 Koi product nahi mila." : "No products are currently available."}</div>}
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
