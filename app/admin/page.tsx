"use client";

import { type FormEvent, type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import type { User } from "@supabase/supabase-js";
import readXlsxFile from "read-excel-file/browser";
import { supabase } from "@/lib/supabase";
import { isCloudinaryImageUrl } from "@/lib/product-image";

type Shop = { id: string; name: string; slug: string; gst_enabled: boolean; gst_rate: number; online_enabled: boolean };
type Product = {
  id: string; product_id: string; shop_id: string; name: string; description: string; brand: string; category: string; variant: string; size: string; color: string;
  section: "sports" | "nutrition"; sku: string | null; purchase_price: number; selling_price: number; mrp: number | null; stock: number; low_stock_at: number;
  active: boolean; featured: boolean; sort_order: number; image_path: string | null; image_gallery: string[];
};
type Supplier = { id: string; shop_id: string; name: string; mobile: string; email: string; address: string };
type SaleItem = { id: string; product_id: string | null; variant_id: string | null; product_name: string; quantity: number; unit_price: number; unit_cost: number };
type Payment = { id: string; amount: number; method: string; paid_at: string };
type Sale = {
  id: string; bill_no: number; source: string; status: string; sale_date: string; customer_name: string;
  mobile: string; subtotal: number; discount_pct: number; coupon_code: string | null; coupon_discount: number; tax_amount: number; total: number;
  sale_items: SaleItem[]; payments: Payment[];
};
type FulfillmentStatus = "not_applicable" | "pending" | "confirmed" | "preparing" | "ready" | "out_for_delivery" | "delivered" | "cancelled";
type OnlineOrder = Sale & {
  fulfillment_status: FulfillmentStatus;
  customer_email: string | null;
  delivery_type: "delivery" | "pickup";
  delivery_address: string;
  delivery_area: string;
  delivery_landmark: string;
  delivery_city: string;
  delivery_postal_code: string;
  delivery_latitude: number | null;
  delivery_longitude: number | null;
  delivery_instructions: string;
  payment_preference: "cash" | "upi";
};
type ProgressStatus = Exclude<FulfillmentStatus, "not_applicable" | "pending" | "cancelled">;
type Purchase = { id: string; supplier_id: string | null; purchase_date: string; total: number; paid: number; note: string; suppliers?: { name: string } | null };
type Expense = { id: string; expense_date: string; category: string; description: string; amount: number };
type Movement = { id: string; product_name: string; quantity_delta: number; reason: string; note: string; created_at: string };
type Review = {
  id: string; product_id: string; rating: number; name: string; comment: string | null;
  status: "pending" | "approved" | "hidden"; created_at: string; product?: { name: string; shop_id: string } | null;
};
type AdminNotification = {
  id: string; title: string; body: string; notification_type: string; sale_id: string | null;
  target_url: string; created_at: string; read_at: string | null;
};
type Coupon = {
  id: string; shop_id: string; code: string; discount_type: "percent" | "fixed"; discount_value: number;
  minimum_subtotal: number; maximum_discount: number | null; expires_at: string | null;
  usage_limit: number | null; used_count: number; active: boolean;
};
type CouponDraft = {
  code: string; discount_type: "percent" | "fixed"; discount_value: string;
  minimum_subtotal: string; maximum_discount: string; expires_at: string; usage_limit: string;
};
type SupplierDraft = { name: string; mobile: string; email: string; address: string };
type Draft = Omit<Product, "id" | "product_id" | "shop_id">;
type CartRow = { product_id: string; quantity: number; unit_cost?: number };
type StockListRow = {
  rowNumber: number; name: string; brand: string; category: string; size: string; color: string;
  purchasePrice: number; sellingPrice: number; stock: number; productId: string;
  exactMatchExists: boolean; addAsNew: boolean;
};

function getSupabase() {
  if (!supabase) throw new Error("Supabase configuration is missing.");
  return supabase;
}

async function saveProductPayload(
  productId: string,
  variantId: string,
  shopId: string,
  payload: Record<string, unknown>
) {
  const supabase = getSupabase();
  const { error } = await supabase.rpc("save_product_variant", {
    p_shop_id: shopId,
    p_product_id: productId,
    p_variant_id: variantId,
    p_product: {
      name: payload.name,
      description: payload.description,
      brand: payload.brand,
      category: payload.category,
      section: payload.section,
      active: payload.active,
      image_path: payload.image_path,
      image_gallery: payload.image_gallery,
      featured: payload.featured,
      sort_order: payload.sort_order,
    },
    p_variant: {
      size: payload.size,
      color: payload.color,
      sku: payload.sku,
      purchase_price: payload.purchase_price,
      selling_price: payload.selling_price,
      mrp: payload.mrp,
      stock: payload.stock,
      low_stock_at: payload.low_stock_at,
      active: payload.active,
    },
  });
  if (error) throw error;
  return false;
}

const money = (value: number) => "₹" + Math.round(Number(value) || 0).toLocaleString("en-IN");
const normalizeMatchField = (value: unknown) => String(value ?? "").normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
const stockMatchKey = (name: unknown, brand: unknown, size: unknown, color: unknown) =>
  [name, brand, size, color].map(normalizeMatchField).join("\u001f");
const invoiceShop = {
  phone: "089627 66006",
  address: "B1, Prince Palace, AB Road, Janki Nagar, opposite Sky Heights, Navlakha, Indore, Madhya Pradesh 452001",
  hours: "Opens at 10:30 AM",
};
const productCategories = ["Cricket", "Football", "Badminton", "Tennis", "Gym & Fitness", "Sports Equipment", "Balls", "Bats", "Sportswear & Clothing", "Footwear", "Accessories"];
const nutritionCategories = ["Whey Protein", "Plant Protein", "Creatine", "Pre-Workout", "BCAA/EAA", "Mass Gainer", "Vitamins", "Omega-3", "Herbal"];
const productSizes = ["XS", "S", "M", "L", "XL", "XXL", "3XL", "28", "30", "32", "34", "36", "38", "40"];
const productColors = ["Black", "White", "Red", "Blue", "Green", "Yellow", "Navy", "Grey", "Orange", "Pink"];
const productLabel = (product: Pick<Product, "name" | "variant" | "size" | "color">) => {
  const options = [product.variant, product.size, product.color].filter(Boolean).join(" / ");
  return options ? `${product.name} · ${options}` : product.name;
};
const escHtml = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (char) => {
  if (char === "&") return "&amp;";
  if (char === "<") return "&lt;";
  if (char === ">") return "&gt;";
  if (char === '"') return "&quot;";
  return "&#39;";
});
const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const emptyDraft: Draft = { name: "", description: "", brand: "", category: "", section: "sports", variant: "", size: "", color: "", sku: "", purchase_price: 0, selling_price: 0, mrp: null, stock: 0, low_stock_at: 5, active: true, featured: false, sort_order: 0, image_path: null, image_gallery: [] };
const emptySupplierDraft: SupplierDraft = { name: "", mobile: "", email: "", address: "" };
const productImages = (product: Pick<Product, "image_path" | "image_gallery">) => {
  const gallery = [...new Set((product.image_gallery || []).filter(isCloudinaryImageUrl))];
  if (!gallery.length && isCloudinaryImageUrl(product.image_path)) gallery.push(product.image_path);
  return gallery;
};
async function compressAdminProductImage(file: File): Promise<File> {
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
const navItems = [
  ["dash", "Dashboard"], ["inbox", "Inbox"], ["inv", "Inventory"], ["orders", "Online orders"], ["photos", "Bulk photos"], ["sell", "Billing"], ["sales", "Counter sales"],
  ["buy", "Purchases"], ["stock", "Stock adjustments"], ["customers", "Customers"], ["reviews", "Reviews"],
  ["suppliers", "Suppliers"], ["expenses", "Expenses"], ["reports", "Reports"], ["settings", "Settings"],
] as const;
type Tab = (typeof navItems)[number][0];

export default function Home() {
  const [user, setUser] = useState<User | null>(null);
  const [shop, setShop] = useState<Shop | null>(null);
  const [role, setRole] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newShopName, setNewShopName] = useState("");
  const [newShopSlug, setNewShopSlug] = useState("");
  const [tab, setTab] = useState<Tab>("dash");
  const [products, setProducts] = useState<Product[]>([]);
  const [stockListRows, setStockListRows] = useState<StockListRow[]>([]);
  const [stockListFileName, setStockListFileName] = useState("");
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [editingSupplierId, setEditingSupplierId] = useState<string | null>(null);
  const [supplierDraft, setSupplierDraft] = useState<SupplierDraft>(emptySupplierDraft);
  const [sales, setSales] = useState<Sale[]>([]);
  const [onlineOrders, setOnlineOrders] = useState<OnlineOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [orderFilter, setOrderFilter] = useState<"open" | "all">("open");
  const [adminNotifications, setAdminNotifications] = useState<AdminNotification[]>([]);
  const [inboxError, setInboxError] = useState("");
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [members, setMembers] = useState<{ user_id: string; role: string }[]>([]);
  const [search, setSearch] = useState("");
  const [billSearch, setBillSearch] = useState("");
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [editingProduct, setEditingProduct] = useState<string | null>(null);
  const [cart, setCart] = useState<CartRow[]>([]);
  const [customerName, setCustomerName] = useState("");
  const [mobile, setMobile] = useState("");
  const [discount, setDiscount] = useState(0);
  const [paid, setPaid] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState("Cash");
  const [editingSale, setEditingSale] = useState<Sale | null>(null);
  const [editItems, setEditItems] = useState<CartRow[]>([]);
  const [editCustomer, setEditCustomer] = useState("");
  const [editMobile, setEditMobile] = useState("");
  const [editDiscount, setEditDiscount] = useState(0);
  const [purchaseSupplier, setPurchaseSupplier] = useState("");
  const [purchaseLines, setPurchaseLines] = useState<CartRow[]>([]);
  const [purchasePaid, setPurchasePaid] = useState(0);
  const [inviteEmail, setInviteEmail] = useState("");
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [couponError, setCouponError] = useState("");
  const [editingCouponId, setEditingCouponId] = useState<string | null>(null);
  const [couponDraft, setCouponDraft] = useState<CouponDraft>({
    code: "", discount_type: "percent", discount_value: "10", minimum_subtotal: "0",
    maximum_discount: "", expires_at: "", usage_limit: "",
  });
  const [reportPeriod, setReportPeriod] = useState("month");
  const [theme, setTheme] = useState("light");

  const loadWorkspace = useCallback(async (activeUser: User) => {
    if (!supabase) return;
    const { data: membership, error: membershipError } = await supabase
      .from("memberships").select("shop_id,role").eq("user_id", activeUser.id).maybeSingle();
    if (membershipError) throw membershipError;
    if (!membership) {
      const { data: accepted, error: inviteError } = await getSupabase().rpc("accept_staff_invite");
      if (!inviteError && accepted) {
        const { data: newMembership, error: newMembershipError } = await getSupabase()
          .from("memberships").select("shop_id,role").eq("user_id", activeUser.id).single();
        if (newMembershipError) throw newMembershipError;
        const { data: invitedShop, error: invitedShopError } = await getSupabase().from("shops").select("*").eq("id", newMembership.shop_id).single();
        if (invitedShopError) throw invitedShopError;
        setRole(newMembership.role);
        setShop(invitedShop as Shop);
        return;
      }
      setRole("");
      setShop(null);
      return;
    }
    const { data: shopData, error: shopError } = await getSupabase().from("shops").select("*").eq("id", membership.shop_id).single();
    if (shopError) throw shopError;
    setRole(membership.role);
    setShop(shopData as Shop);
  }, []);

  const refresh = useCallback(async () => {
    if (!supabase || !shop) return;
    const results = await Promise.all([
      getSupabase().rpc("list_shop_products_with_variants", { p_shop_id: shop.id }),
      getSupabase().from("suppliers").select("*").eq("shop_id", shop.id).order("name"),
      getSupabase().rpc("list_shop_sales_with_variants", { p_shop_id: shop.id }),
      getSupabase().from("purchases").select("*,suppliers(name),supplier_payments(amount)").eq("shop_id", shop.id).order("purchase_date", { ascending: false }).limit(500),
      getSupabase().from("expenses").select("*").eq("shop_id", shop.id).order("expense_date", { ascending: false }).limit(500),
      getSupabase().from("stock_movements").select("*").eq("shop_id", shop.id).order("created_at", { ascending: false }).limit(100),
      getSupabase().from("memberships").select("user_id,role").eq("shop_id", shop.id),
    ]);
    const failed = results.find((result) => result.error);
    if (failed?.error) throw failed.error;
    setProducts((results[0].data || []) as Product[]);
    setSuppliers((results[1].data || []) as Supplier[]);
    setSales((results[2].data || []) as Sale[]);
    setPurchases((results[3].data || []) as Purchase[]);
    setExpenses((results[4].data || []) as Expense[]);
    setMovements((results[5].data || []) as Movement[]);
    setMembers((results[6].data || []) as { user_id: string; role: string }[]);
  }, [shop]);

  const loadOnlineOrders = useCallback(async () => {
    if (!shop || !supabase) return;
    setOrdersLoading(true);
    try {
      const { data, error: loadError } = await getSupabase().rpc("list_shop_online_orders", { p_shop_id: shop.id });
      if (loadError) throw loadError;
      setOnlineOrders((data || []) as OnlineOrder[]);
    } finally {
      setOrdersLoading(false);
    }
  }, [shop]);

  const loadAdminNotifications = useCallback(async () => {
    if (!shop || !supabase) return;
    const { data, error: loadError } = await getSupabase().rpc("list_admin_notifications", { p_shop_id: shop.id });
    if (loadError) {
      setInboxError(message(loadError));
      throw loadError;
    }
    setAdminNotifications((data || []) as AdminNotification[]);
    setInboxError("");
  }, [shop?.id]);

  const loadCoupons = useCallback(async () => {
    if (!shop || role !== "owner") return;
    const { data, error: loadError } = await getSupabase().from("store_coupons")
      .select("*").eq("shop_id", shop.id).order("created_at", { ascending: false });
    if (loadError) throw loadError;
    setCoupons((data || []) as Coupon[]);
  }, [shop, role]);

  const loadReviews = useCallback(async () => {
    if (!shop || role !== "owner") return;
    const { data, error: loadError } = await getSupabase().from("product_reviews")
      .select("id,product_id,rating,name,comment,status,created_at,product:products!inner(name,shop_id)")
      .eq("product.shop_id", shop.id)
      .order("created_at", { ascending: false })
      .limit(500);
    if (loadError) throw loadError;
    const rows = (data || []) as unknown as (Omit<Review, "product"> & { product: Review["product"] | Review["product"][] })[];
    setReviews(rows.map((review) => ({
      ...review,
      product: Array.isArray(review.product) ? review.product[0] || null : review.product,
    })));
  }, [shop, role]);

  useEffect(() => {
    if (role !== "owner") return;
    void loadReviews().catch((loadError: unknown) => {
      setError(loadError instanceof Error ? loadError.message : "Reviews could not be loaded.");
    });
  }, [role, loadReviews]);

  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    const savedTheme = localStorage.getItem("sportshub-theme") || "light";
    setTheme(savedTheme);
    document.documentElement.dataset.theme = savedTheme;
    getSupabase().auth.getSession().then(async ({ data }) => {
      const activeUser = data.session?.user || null;
      setUser(activeUser);
      if (activeUser) {
        try { await loadWorkspace(activeUser); } catch (e) { setError(message(e)); }
      }
      setLoading(false);
    });
    const { data: listener } = getSupabase().auth.onAuthStateChange((_event, session) => {
      setUser(session?.user || null);
      if (!session) { setShop(null); setRole(""); }
    });
    return () => listener.subscription.unsubscribe();
  }, [loadWorkspace]);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("inbox") === "orders") setTab("inbox");
  }, []);

  useEffect(() => {
    if (!shop) return;
    refresh().catch((e) => setError(message(e)));
  }, [shop, refresh]);

  useEffect(() => {
    if (!shop || tab !== "orders") return;
    loadOnlineOrders().catch((loadError: unknown) => {
      setError(`Online orders could not be loaded. Apply migration 021 if it has not been installed. ${message(loadError)}`);
    });
  }, [shop, tab, loadOnlineOrders]);

  useEffect(() => {
    if (!shop) {
      setAdminNotifications([]);
      return;
    }
    let active = true;
    const refreshInbox = async () => {
      try {
        await loadAdminNotifications();
      } catch {
        if (active && tab === "inbox") setInboxError("Inbox notifications could not be loaded.");
      }
    };
    void refreshInbox();
    const timer = window.setInterval(() => void refreshInbox(), 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, [shop?.id, tab, loadAdminNotifications]);

  useEffect(() => {
    if (!shop || role !== "owner" || tab !== "settings") return;
    setCouponError("");
    loadCoupons().catch((e) => setCouponError(message(e)));
  }, [shop, role, tab, loadCoupons]);

  function message(value: unknown) {
    if (value instanceof Error) return value.message;
    if (value && typeof value === "object") {
      const error = value as { message?: unknown; details?: unknown; hint?: unknown; code?: unknown };
      if (error.code === "PGRST205") {
        return "The Supabase database schema is missing. Run the SQL migrations in supabase/migrations in order, then reload this page.";
      }
      const parts = [error.message, error.details, error.hint, error.code]
        .filter((part): part is string => typeof part === "string" && part.trim().length > 0);
      return parts.length ? parts.join(" — ") : JSON.stringify(value) || "An unexpected error occurred.";
    }
    return String(value);
  }
  async function action(work: () => Promise<void>, success?: string) {
    setBusy(true); setError(""); setNotice("");
    try { await work(); if (success) setNotice(success); }
    catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  async function notifyCustomerOrderStatus(saleId: string, status: Exclude<FulfillmentStatus, "not_applicable" | "pending">) {
    try {
      const { data: { session }, error: sessionError } = await getSupabase().auth.getSession();
      if (sessionError) throw sessionError;
      if (!session) throw new Error("Sign in again.");
      const response = await fetch("/api/push/order-status", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ saleId, status }),
      });
      const result = await response.json() as { error?: string; notified?: boolean; configured?: boolean; inAppNotified?: boolean; duplicate?: boolean };
      if (!response.ok) throw new Error(result.error || "Push notification could not be sent.");
      if (result.duplicate) return;
      if (!result.configured) setError(`Order status saved${result.inAppNotified ? " and the in-app alert was added" : ""}. Customer push notifications need VAPID keys configured.`);
      else if (!result.notified) setError(`Order status saved${result.inAppNotified ? " and the in-app alert was added" : ""}, but this customer has no active push subscription.`);
    } catch (notifyError) {
      setError(`Order status saved and the in-app alert is available, but customer push delivery failed: ${message(notifyError)}`);
    }
  }
  async function sendCustomerNotification(order: OnlineOrder) {
    const notificationMessage = prompt(`Send a message to the customer for order B${order.bill_no} (up to 300 characters):`);
    if (!notificationMessage?.trim()) return;
    await action(async () => {
      const { data: { session }, error: sessionError } = await getSupabase().auth.getSession();
      if (sessionError) throw sessionError;
      if (!session) throw new Error("Sign in again.");
      const response = await fetch("/api/push/admin-message", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ saleId: order.id, message: notificationMessage.trim() }),
      });
      const result = await response.json() as { error?: string; inAppNotified?: boolean; notified?: boolean; configured?: boolean };
      if (!response.ok) throw new Error(result.error || "Customer notification could not be sent.");
      if (!result.configured) setError("In-app message sent. Browser push needs VAPID keys configured.");
      else if (!result.notified) setError("In-app message sent, but this customer has no active push subscription.");
    }, "Customer notification sent.");
  }
  async function moderateReview(id: string, operation: "approve" | "hide" | "delete") {
    await action(async () => {
      const { data: { session }, error: sessionError } = await getSupabase().auth.getSession();
      if (sessionError) throw sessionError;
      if (!session) throw new Error("Sign in again before moderating reviews.");
      const response = await fetch("/api/admin/reviews", {
        method: operation === "delete" ? "DELETE" : "PATCH",
        headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify(operation === "delete"
          ? { id }
          : { id, status: operation === "approve" ? "approved" : "hidden" }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "Review moderation failed.");
      await loadReviews();
    }, operation === "delete" ? "Review deleted." : `Review ${operation === "approve" ? "approved" : "hidden"}.`);
  }
  async function signIn(event: FormEvent) {
    event.preventDefault();
    if (!supabase) return;
    await action(async () => {
      const { error: authError } = await getSupabase().auth.signInWithPassword({ email, password });
      if (authError) throw authError;
      const { data } = await getSupabase().auth.getUser();
      if (data.user) { setUser(data.user); await loadWorkspace(data.user); }
    });
  }
  async function signUp(event?: FormEvent) {
    event?.preventDefault();
    if (!supabase) return;
    await action(async () => {
      const { data, error: authError } = await getSupabase().auth.signUp({ email, password });
      if (authError) throw authError;
      if (data.user && data.session) { setUser(data.user); await loadWorkspace(data.user); }
      else setNotice("Account created. Verify your email, then sign in to continue.");
    });
  }
  async function createShop(event: FormEvent) {
    event.preventDefault();
    if (!user) return;
    await action(async () => {
      const { data: shopId, error: createError } = await getSupabase().rpc("create_shop", {
        p_name: newShopName.trim(),
        p_slug: newShopSlug.trim().toLowerCase(),
      });
      if (createError) throw createError;
      if (typeof shopId !== "string") throw new Error("The store was not created. Please try again.");
      const { data: shopData, error: shopError } = await getSupabase()
        .from("shops").select("*").eq("id", shopId).single();
      if (shopError) throw shopError;
      setShop(shopData as Shop);
      setRole("owner");
    }, "Store created.");
  }
  async function logout() { await getSupabase().auth.signOut(); setUser(null); setShop(null); }
  async function sync() {
    await refresh();
    if (tab === "orders") await loadOnlineOrders();
    if (!shop || !supabase || (role !== "owner" && role !== "staff")) return;
    const { data: { session }, error: sessionError } = await getSupabase().auth.getSession();
    if (sessionError || !session) throw new Error("Sign in again to refresh the public catalog.");
    const response = await fetch("/api/admin/catalog/revalidate", {
      method: "POST",
      headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ shopId: shop.id }),
    });
    const result = await response.json() as { error?: string };
    if (!response.ok) throw new Error(result.error || "The public catalog could not be refreshed.");
  }
  async function saveCoupon(event: FormEvent) {
    event.preventDefault();
    if (!shop || role !== "owner") return;
    const code = couponDraft.code.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,30}$/.test(code)) {
      setError("Coupon codes must be 3–30 letters, numbers, dashes or underscores.");
      return;
    }
    const value = Number(couponDraft.discount_value);
    const minimum = Number(couponDraft.minimum_subtotal);
    const maximum = couponDraft.maximum_discount ? Number(couponDraft.maximum_discount) : null;
    const usage = couponDraft.usage_limit ? Number(couponDraft.usage_limit) : null;
    if (!Number.isFinite(value) || value <= 0 || (couponDraft.discount_type === "percent" && value > 100)) {
      setError("Enter a valid discount (percentage must be 1–100).");
      return;
    }
    await action(async () => {
      const couponData = {
        shop_id: shop.id,
        code,
        discount_type: couponDraft.discount_type,
        discount_value: value,
        minimum_subtotal: minimum,
        maximum_discount: maximum,
        expires_at: couponDraft.expires_at ? new Date(couponDraft.expires_at).toISOString() : null,
        usage_limit: usage,
      };
      const result = editingCouponId
        ? await getSupabase().from("store_coupons").update(couponData).eq("id", editingCouponId).eq("shop_id", shop.id)
        : await getSupabase().from("store_coupons").insert(couponData);
      if (result.error) throw result.error;
      await loadCoupons();
      setEditingCouponId(null);
      setCouponDraft({
        code: "", discount_type: "percent", discount_value: "10", minimum_subtotal: "0",
        maximum_discount: "", expires_at: "", usage_limit: "",
      });
    }, editingCouponId ? "Coupon updated." : "Coupon created.");
  }
  async function toggleCoupon(coupon: Coupon) {
    await action(async () => {
      const { error: updateError } = await getSupabase().from("store_coupons")
        .update({ active: !coupon.active }).eq("id", coupon.id).eq("shop_id", coupon.shop_id);
      if (updateError) throw updateError;
      await loadCoupons();
    }, coupon.active ? "Coupon disabled." : "Coupon enabled.");
  }

  const paymentTotal = (sale: Sale) => (sale.payments || []).reduce((sum, item) => sum + Number(item.amount), 0);
  const fulfillmentLabels: Record<FulfillmentStatus, string> = {
    not_applicable: "—",
    pending: "New order",
    confirmed: "Confirmed",
    preparing: "Preparing",
    ready: "Ready",
    out_for_delivery: "Out for delivery",
    delivered: "Delivered / collected",
    cancelled: "Cancelled",
  };
  function nextOrderStatus(order: OnlineOrder): ProgressStatus | null {
    if (order.fulfillment_status === "confirmed") return "preparing";
    if (order.fulfillment_status === "preparing") return "ready";
    if (order.fulfillment_status === "ready") return order.delivery_type === "delivery" ? "out_for_delivery" : "delivered";
    if (order.fulfillment_status === "out_for_delivery") return "delivered";
    return null;
  }
  function nextOrderActionLabel(order: OnlineOrder) {
    const next = nextOrderStatus(order);
    if (next === "preparing") return "Start preparing";
    if (next === "ready") return "Mark ready";
    if (next === "out_for_delivery") return "Dispatch order";
    if (next === "delivered") return order.delivery_type === "pickup" ? "Mark collected" : "Mark delivered";
    return "";
  }
  const purchasePaidTotal = (purchase: Purchase) =>
    Number(purchase.paid) + ((purchase as Purchase & { supplier_payments?: { amount: number }[] }).supplier_payments || []).reduce((sum, p) => sum + Number(p.amount), 0);
  const cartTotal = useMemo(() => cart.reduce((sum, row) => {
    const product = products.find((item) => item.id === row.product_id);
    return sum + (product ? Number(product.selling_price) * row.quantity : 0);
  }, 0), [cart, products]);
  const afterDiscount = cartTotal * (1 - Math.min(100, Math.max(0, discount)) / 100);
  const saleTax = shop?.gst_enabled ? afterDiscount * Number(shop.gst_rate) / 100 : 0;
  const billTotal = afterDiscount + saleTax;
  const lowProducts = products.filter((p) => p.stock <= p.low_stock_at);
  const dues = sales.filter((sale) => sale.status !== "cancelled").reduce((sum, sale) => sum + Math.max(0, Number(sale.total) - paymentTotal(sale)), 0);

  if (loading) return <main><div className="card">Loading SportsHub...</div></main>;
  if (!supabase) return <main><div className="card auth"><h1>🏅 SportsHub</h1><h2>Connect Supabase</h2><p>Add your Supabase project URL and publishable/anon key to <code>.env.local</code>, then restart the app.</p><p className="muted">See the project setup instructions and run the SQL migration before signing in.</p></div></main>;
  if (!user) return <main><form className="card auth" onSubmit={signIn}>
    <h1>🏅 SportsHub</h1><p className="muted">Shop Manager · Inventory &amp; Accounts</p>
    <label>Email</label><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
    <label style={{ marginTop: 10 }}>Password</label><input type="password" minLength={6} required value={password} onChange={(e) => setPassword(e.target.value)} />
    <div className="actions" style={{ marginTop: 12 }}><button className="btn" disabled={busy}>Sign in</button><button type="button" className="btn alt" disabled={busy} onClick={() => void signUp()}>Create account</button></div>
    {error && <p className="error">{error}</p>}{notice && <p className="success">{notice}</p>}
    <p className="muted">Shop data is stored in your configured Supabase project. Client-side passwords are managed by Supabase Auth.</p>
  </form></main>;
  if (!shop) return <main><div className="card auth">
    <h2>No store access</h2><p className="muted">Signed in as {user.email}</p>
    <p>If you are joining an existing store, ask its owner for a staff invitation. Otherwise, create a store to set up this project.</p>
    <form onSubmit={(event) => void createShop(event)}>
      <label>Store name</label>
      <input required maxLength={120} value={newShopName} onChange={(event) => setNewShopName(event.target.value)} />
      <label style={{ marginTop: 10 }}>Store address</label>
      <input required pattern="[a-z0-9]+(-[a-z0-9]+)*" title="Use lowercase letters, numbers, and hyphens." value={newShopSlug} onChange={(event) => setNewShopSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))} />
      <p className="muted">Public address: /store/{newShopSlug || "your-store-address"}</p>
      <button className="btn" disabled={busy}>Create store</button>
    </form>
    {error && <p className="error">{error}</p>}<button type="button" className="btn alt" onClick={() => void logout()}>Sign out</button>
  </div></main>;
  const activeShop = shop;

  const loadStockList = async (file: File | undefined) => {
    if (!file) return;
    setError(""); setNotice("");
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error("Stock list must be smaller than 10 MB.");
      const sheets = await readXlsxFile(file);
      const sheetRows = sheets[0]?.data;
      if (!sheetRows?.length) throw new Error("The stock list is empty.");
      const headers = sheetRows[0].map(normalizeMatchField);
      const required = ["product name", "brand", "category", "size", "colour", "purchase price", "selling price", "stock"];
      const missing = required.filter((header) => !headers.includes(header));
      if (missing.length) throw new Error(`Missing columns: ${missing.join(", ")}.`);
      const column = new Map(headers.map((header, index) => [header, index]));
      const value = (cells: (typeof sheetRows)[number], header: string) => {
        const index = column.get(header);
        return index === undefined ? "" : String(cells[index] ?? "").trim();
      };
      const amount = (raw: string, label: string, rowNumber: number, integer = false) => {
        const parsed = Number(raw.replace(/[₹,]/g, ""));
        if (!raw || !Number.isFinite(parsed) || parsed < 0 || (integer && !Number.isInteger(parsed))) {
          throw new Error(`Invalid ${label} on spreadsheet row ${rowNumber}.`);
        }
        return parsed;
      };
      const parsedRows = sheetRows.slice(1).flatMap((cells, index) => {
        const rowNumber = index + 2;
        const name = value(cells, "product name");
        if (!name) return [];
        return [{
          rowNumber,
          name,
          brand: value(cells, "brand"),
          category: value(cells, "category"),
          size: value(cells, "size"),
          color: value(cells, "colour"),
          purchasePrice: amount(value(cells, "purchase price"), "purchase price", rowNumber),
          sellingPrice: amount(value(cells, "selling price"), "selling price", rowNumber),
          stock: amount(value(cells, "stock"), "stock", rowNumber, true),
        }];
      });
      if (!parsedRows.length) throw new Error("No product rows were found.");
      const matchedRows = parsedRows.map((row) => {
        const candidates = products.filter((product) =>
          stockMatchKey(product.name, product.brand, product.size, product.color) ===
          stockMatchKey(row.name, row.brand, row.size, row.color)
        );
        return {
          ...row,
          productId: candidates.length === 1 ? candidates[0].id : "",
          exactMatchExists: candidates.length > 0,
          addAsNew: false,
        };
      });
      setStockListRows(matchedRows);
      setStockListFileName(file.name);
    } catch (loadError) {
      setError(message(loadError));
      setStockListRows([]);
      setStockListFileName("");
    }
  };

  const applyStockList = async () => {
    const selectedRows = stockListRows.filter((row) => row.productId);
    const newRows = stockListRows.filter((row) => row.addAsNew);
    if (!selectedRows.length && !newRows.length) { setError("Select an existing product or choose Add as new for a row."); return; }
    const productIds = selectedRows.map((row) => row.productId);
    if (new Set(productIds).size !== productIds.length) {
      setError("Each existing product can be matched to only one stock-list row.");
      return;
    }
    if (newRows.some((row) => row.exactMatchExists)) {
      setError("A row with an exact existing match cannot be added as a new product.");
      return;
    }
    const newKeys = newRows.map((row) => stockMatchKey(row.name, row.brand, `${row.category}|${row.size}`, row.color));
    if (new Set(newKeys).size !== newKeys.length) {
      setError("The new-product selection contains duplicate name/brand/category/size/colour rows.");
      return;
    }
    const skipped = stockListRows.length - selectedRows.length - newRows.length;
    if (!confirm(`Update ${selectedRows.length} existing product(s) and add ${newRows.length} new product(s) from ${stockListFileName}? ${skipped} row(s) will be skipped.`)) return;
    await action(async () => {
      let updated = 0;
      let added = 0;
      const failures: string[] = [];
      const completedRows = new Set<number>();
      for (const row of selectedRows) {
        const product = products.find((item) => item.id === row.productId && item.shop_id === activeShop.id);
        if (!product) { failures.push(`Row ${row.rowNumber}: selected product is no longer available.`); continue; }
        const { error: detailsError } = await getSupabase().from("products").update({
          name: row.name,
          brand: row.brand,
          category: row.category,
          size: row.size,
          color: row.color,
          purchase_price: row.purchasePrice,
          selling_price: row.sellingPrice,
        }).eq("id", product.id).eq("shop_id", activeShop.id);
        if (detailsError) { failures.push(`Row ${row.rowNumber} (${row.name}): ${detailsError.message}`); continue; }
        const delta = row.stock - product.stock;
        if (delta !== 0) {
          const { error: stockError } = await getSupabase().rpc("adjust_stock", {
            p_shop_id: activeShop.id,
            p_product_id: product.id,
            p_delta: delta,
            p_reason: "manual",
            p_note: `Stock list import: ${stockListFileName}, row ${row.rowNumber}`,
          });
          if (stockError) { failures.push(`Row ${row.rowNumber} (${row.name}): product details saved, but stock adjustment failed: ${stockError.message}`); continue; }
        }
        updated++;
        completedRows.add(row.rowNumber);
      }
      for (const row of newRows) {
        const { error: insertError } = await getSupabase().from("products").insert({
          id: crypto.randomUUID(),
          shop_id: activeShop.id,
          name: row.name,
          brand: row.brand,
          category: row.category,
          variant: "",
          size: row.size,
          color: row.color,
          sku: null,
          purchase_price: row.purchasePrice,
          selling_price: row.sellingPrice,
          stock: row.stock,
          low_stock_at: 5,
          active: true,
          image_path: null,
          image_gallery: [],
        });
        if (insertError) { failures.push(`Row ${row.rowNumber} (${row.name}): ${insertError.message}`); continue; }
        added++;
        completedRows.add(row.rowNumber);
      }
      await sync();
      setStockListRows((rows) => rows.filter((row) => !completedRows.has(row.rowNumber)));
      if (failures.length) throw new Error(`${updated} existing product(s) updated and ${added} new product(s) added. ${failures.length} row(s) failed: ${failures.join(" | ")}`);
      setStockListFileName("");
      setNotice(`${updated} existing product(s) updated and ${added} new product(s) added. ${skipped} row(s) skipped.`);
    });
  };

  const addProduct = async (event: FormEvent) => {
    event.preventDefault();
    await action(async () => {
      if (productImages(draft).length + imageFiles.length > 8) throw new Error("A product can have up to 8 photos in total.");
      if (imageFiles.length > 8) throw new Error("Choose no more than 8 photos per product.");
      if (imageFiles.some((image) => !["image/jpeg", "image/png", "image/webp"].includes(image.type) || image.size > 5 * 1024 * 1024 || image.size === 0)) {
        throw new Error("Each photo must be a JPG, PNG, or WebP image smaller than 5 MB.");
      }
      if (draft.mrp !== null && draft.mrp < draft.selling_price) {
        throw new Error("MRP must be equal to or greater than the selling price.");
      }
      const currentVariant = editingProduct ? products.find((product) => product.id === editingProduct) : null;
      if (editingProduct && !currentVariant) throw new Error("The variant being edited is no longer available.");
      const productId = currentVariant?.product_id || crypto.randomUUID();
      const variantId = currentVariant?.id || crypto.randomUUID();
      const productData = { ...draft, sku: draft.sku?.trim() || null };
      await saveProductPayload(productId, variantId, activeShop.id, productData);
      if (!editingProduct) {
        setEditingProduct(variantId);
      }
      if (imageFiles.length) {
        const { data: { session }, error: sessionError } = await getSupabase().auth.getSession();
        if (sessionError) throw sessionError;
        if (!session) throw new Error("Sign in again before uploading the image.");
        const formData = new FormData();
        imageFiles.forEach((image) => formData.append("files", image));
        formData.set("shopId", activeShop.id);
        formData.set("productId", productId);
        formData.set("variantId", variantId);
        const response = await fetch("/api/cloudinary/product-image", {
          method: "POST",
          headers: { Authorization: `Bearer ${session.access_token}` },
          body: formData,
        });
        const result: unknown = await response.json();
        if (!response.ok) {
          const errorMessage = result && typeof result === "object" && "error" in result && typeof result.error === "string"
            ? result.error : "Cloudinary image upload failed.";
          throw new Error(errorMessage);
        }
      }
      await sync();
      setNotice(editingProduct ? "Variant updated." : "Product and first variant added.");
      setDraft(emptyDraft); setImageFiles([]); setEditingProduct(null);
    });
  };
  const startEditProduct = (product: Product) => {
    setEditingProduct(product.id);
    setDraft({ name: product.name, description: product.description || "", brand: product.brand, category: product.category, section: product.section || "sports", variant: product.variant, size: product.size || "", color: product.color || "", sku: product.sku || "", purchase_price: Number(product.purchase_price), selling_price: Number(product.selling_price), mrp: product.mrp == null ? null : Number(product.mrp), stock: Number(product.stock), low_stock_at: Number(product.low_stock_at), active: product.active, featured: !!product.featured, sort_order: Number(product.sort_order || 0), image_path: product.image_path, image_gallery: product.image_gallery || [] });
    setImageFiles([]);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const finishSale = async () => {
    if (!cart.length) return setError("Add at least one product to the bill.");
    await action(async () => {
      const { error: saleError } = await getSupabase().rpc("create_sale", {
        p_shop_id: activeShop.id, p_customer_name: customerName, p_mobile: mobile,
        p_items: cart.map((row) => ({ variant_id: row.product_id, quantity: row.quantity })),
        p_discount_pct: discount, p_paid: paid, p_method: paymentMethod,
      });
      if (saleError) throw saleError;
      setCart([]); setCustomerName(""); setMobile(""); setDiscount(0); setPaid(0); await sync(); setTab("sales");
    }, "Bill completed and stock updated.");
  };
  const addPurchase = async (event: FormEvent) => {
    event.preventDefault();
    await action(async () => {
      const { error: purchaseError } = await getSupabase().rpc("record_variant_purchase", {
        p_shop_id: activeShop.id, p_supplier_id: purchaseSupplier || null,
        p_items: purchaseLines.map((row) => ({ variant_id: row.product_id, quantity: row.quantity, unit_cost: row.unit_cost || 0 })),
        p_paid: purchasePaid, p_note: "",
      });
      if (purchaseError) throw purchaseError;
      setPurchaseLines([]); setPurchasePaid(0); await sync();
    }, "Purchase recorded and stock updated.");
  };

  const addItemTo = (rows: CartRow[], setRows: (rows: CartRow[]) => void, productId: string) => {
    const product = products.find((p) => p.id === productId);
    if (!product) return;
    const found = rows.find((row) => row.product_id === productId);
    if ((found?.quantity || 0) + 1 > product.stock) return setError(`Only ${product.stock} units of ${productLabel(product)} are in stock.`);
    setError("");
    setRows(found ? rows.map((row) => row.product_id === productId ? { ...row, quantity: row.quantity + 1 } : row) : [...rows, { product_id: productId, quantity: 1 }]);
  };
  const addPurchaseItem = (productId: string) => {
    const product = products.find((p) => p.id === productId);
    if (!product) return;
    const existing = purchaseLines.find((row) => row.product_id === productId);
    setPurchaseLines(existing
      ? purchaseLines.map((row) => row.product_id === productId ? { ...row, quantity: row.quantity + 1 } : row)
      : [...purchaseLines, { product_id: productId, quantity: 1, unit_cost: Number(product.purchase_price) }]);
  };
  const receivePayment = async (sale: Sale) => {
    const due = Number(sale.total) - paymentTotal(sale);
    const raw = window.prompt(`Amount received (due ${money(due)})`, String(due));
    if (!raw) return;
    const amount = Number(raw);
    if (!Number.isFinite(amount) || amount <= 0) return setError("Enter a valid payment amount.");
    const method = window.prompt("Payment method: Cash, UPI or Card", "Cash");
    if (!method || !["Cash", "UPI", "Card"].includes(method)) return setError("Choose Cash, UPI or Card.");
    await action(async () => {
      const { error: payError } = await getSupabase().rpc("receive_sale_payment", { p_sale_id: sale.id, p_amount: amount, p_method: method });
      if (payError) throw payError;
      await sync();
    }, "Payment received.");
  };
  const startEditSale = (sale: Sale) => {
    setEditingSale(sale);
    setEditItems(sale.sale_items.filter((item) => item.variant_id).map((item) => ({ product_id: item.variant_id!, quantity: item.quantity })));
    setEditCustomer(sale.customer_name);
    setEditMobile(sale.mobile);
    setEditDiscount(Number(sale.discount_pct));
    setError("");
  };
  const saveSaleEdit = async () => {
    if (!editingSale) return;
    await action(async () => {
      const { error: updateError } = await getSupabase().rpc("update_counter_sale", {
        p_sale_id: editingSale.id, p_customer_name: editCustomer, p_mobile: editMobile,
        p_items: editItems.filter((item) => item.quantity > 0), p_discount_pct: editDiscount,
      });
      if (updateError) throw updateError;
      setEditingSale(null); setEditItems([]); await sync();
    }, "Bill updated and stock reconciled.");
  };
  const deleteSale = async (sale: Sale) => {
    if (!confirm(`Delete bill B${sale.bill_no}? Its items will return to stock.`)) return;
    await action(async () => {
      const { error: deleteError } = await getSupabase().rpc("delete_counter_sale", { p_sale_id: sale.id });
      if (deleteError) throw deleteError;
      await sync();
    }, "Bill deleted and stock returned.");
  };
  const printSale = (sale: Sale, format: "a4" | "small" = "a4") => {
    const printWindow = window.open("", "_blank", format === "small" ? "width=480,height=760" : "width=900,height=1000");
    if (!printWindow) { setError("Allow pop-ups to print the bill."); return; }
    const paid = sale.payments.reduce((sum, payment) => sum + Number(payment.amount), 0);
    const due = Math.max(0, Number(sale.total) - paid);
    const status = due === 0 ? "Paid" : paid > 0 ? "Part paid" : "Unpaid";
    const statusClass = due === 0 ? "paid" : paid > 0 ? "partial" : "unpaid";
    const saleDate = new Date(sale.sale_date);
    const dateText = Number.isNaN(saleDate.getTime()) ? "—" : saleDate.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
    const rows = sale.sale_items.map((item) => format === "small"
      ? `<tr><td><strong>${escHtml(item.product_name)}</strong><small class="item-meta">${item.quantity} × ${money(Number(item.unit_price))}</small></td><td class="number">${money(Number(item.unit_price) * item.quantity)}</td></tr>`
      : `<tr><td><strong>${escHtml(item.product_name)}</strong></td><td class="number">${item.quantity}</td><td class="number">${money(Number(item.unit_price))}</td><td class="number">${money(Number(item.unit_price) * item.quantity)}</td></tr>`
    ).join("");
    const paymentRows = sale.payments.map((payment) => {
      const paymentDate = new Date(payment.paid_at);
      const paymentDateText = Number.isNaN(paymentDate.getTime()) ? "—" : paymentDate.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
      return format === "small"
        ? `<p><span>${escHtml(paymentDateText)} · ${escHtml(payment.method)}</span><strong>${money(Number(payment.amount))}</strong></p>`
        : `<tr><td>${escHtml(paymentDateText)}</td><td>${escHtml(payment.method)}</td><td class="number">${money(Number(payment.amount))}</td></tr>`;
    }).join("");
    const discountAmount = sale.coupon_code
      ? Number(sale.coupon_discount)
      : Number(sale.subtotal) * Number(sale.discount_pct) / 100;
    const pageSetup = format === "small" ? "@page{size:A5;margin:7mm}" : "@page{size:A4;margin:14mm}";
    const itemHeaders = format === "small"
      ? "<tr><th>Product</th><th class=\"number\">Amount</th></tr>"
      : '<tr><th>Product / description</th><th class="number">Qty</th><th class="number">Rate</th><th class="number">Amount</th></tr>';
    const paymentsMarkup = paymentRows
      ? format === "small" ? `<div class="payment-list">${paymentRows}</div>` : `<table><thead><tr><th>Date</th><th>Method</th><th class="number">Amount</th></tr></thead><tbody>${paymentRows}</tbody></table>`
      : "<p>No payment received yet.</p>";
    printWindow.document.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>City Sports · Bill B${sale.bill_no}</title><style>
      *{box-sizing:border-box}body{margin:0;padding:24px;color:#20242a;background:#f2f3f5;font:14px/1.5 Arial,Helvetica,sans-serif}
      .invoice{max-width:790px;margin:0 auto;padding:36px 42px;background:#fff;box-shadow:0 12px 40px rgba(20,25,35,.12)}
      .top{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;padding-bottom:22px;border-bottom:3px solid #d71920}
      .brand{margin:0;color:#15151a;font-size:30px;font-weight:900;letter-spacing:2px}.brand span{color:#d71920}
      .tagline{margin:3px 0 0;color:#666;font-size:12px;letter-spacing:1px;text-transform:uppercase}
      .shop-details{max-width:390px;margin-top:12px;color:#4b5563;font-size:12px}
      .invoice-label{text-align:right}.invoice-label h2{margin:0;color:#d71920;font-size:24px;letter-spacing:1px;text-transform:uppercase}
      .invoice-label p{margin:5px 0;color:#4b5563}.status{display:inline-block;margin-top:6px;padding:4px 10px;border-radius:20px;font-size:11px;font-weight:700;text-transform:uppercase}
      .paid{color:#166534;background:#dcfce7}.partial{color:#92400e;background:#fef3c7}.unpaid{color:#991b1b;background:#fee2e2}
      .details{display:grid;grid-template-columns:1fr 1fr;gap:22px;margin:24px 0}.detail-box{padding:14px 16px;border:1px solid #e5e7eb;border-radius:8px}
      .detail-box h3{margin:0 0 8px;color:#6b7280;font-size:11px;letter-spacing:1px;text-transform:uppercase}.detail-box p{margin:3px 0}
      table{width:100%;border-collapse:collapse;margin:16px 0}th{padding:10px 8px;color:#4b5563;background:#f3f4f6;font-size:11px;letter-spacing:.5px;text-align:left;text-transform:uppercase}
      td{padding:11px 8px;border-bottom:1px solid #e5e7eb;vertical-align:top}th.number,td.number{text-align:right;white-space:nowrap}
      .summary{width:min(360px,100%);margin:18px 0 0 auto}.summary-row{display:flex;justify-content:space-between;gap:20px;padding:6px 0;color:#4b5563}
      .summary-row.total{margin-top:5px;padding:12px 0;border-top:2px solid #20242a;color:#111827;font-size:20px;font-weight:800}
      .summary-row.balance{margin-top:4px;padding:11px 12px;border-radius:6px;color:#111827;background:#f3f4f6;font-weight:700}
      .payments{margin-top:28px}.payments h3{margin:0;color:#20242a;font-size:15px}
      .payments table{margin-top:8px}.payments th,.payments td{padding:8px}
      .item-meta{display:block;color:#6b7280;font-size:11px}.payment-list p{display:flex;justify-content:space-between;gap:10px;margin:5px 0;padding:5px 0;border-bottom:1px solid #e5e7eb}
      .footer{margin-top:30px;padding-top:16px;border-top:1px solid #e5e7eb;color:#6b7280;text-align:center;font-size:12px}
      ${pageSetup}
      @media print{body{padding:0;background:#fff}.invoice{max-width:none;padding:0;box-shadow:none}.no-print{display:none!important}}
      @media(max-width:600px){body{padding:8px}.invoice{padding:22px 18px}.top{flex-direction:column}.invoice-label{text-align:left}.details{grid-template-columns:1fr}.brand{font-size:26px}}
      .small .invoice{max-width:148mm;padding:16px 18px;font-size:12px}.small .top{display:block;padding-bottom:12px}.small .invoice-label{margin-top:12px;text-align:left}.small .invoice-label h2{font-size:20px}.small .brand{font-size:25px}.small .shop-details{font-size:10px}.small .details{grid-template-columns:1fr;gap:8px;margin:14px 0}.small .detail-box{padding:9px 11px}.small table{margin:9px 0}.small th,.small td{padding:6px 4px;font-size:10px}.small .summary{width:100%;margin-top:10px}.small .summary-row{padding:4px 0;font-size:11px}.small .summary-row.total{padding:8px 0;font-size:16px}.small .summary-row.balance{padding:8px}.small .payments{margin-top:14px}.small .payments h3{font-size:13px}.small .footer{margin-top:16px;padding-top:10px;font-size:10px}
      @media print{.small .invoice{max-width:none;padding:0;box-shadow:none}}
    </style></head><body class="${format}">
      <main class="invoice">
      <header class="top"><div><h1 class="brand">CITY <span>SPORTS</span></h1><p class="tagline">Gear up · Game on</p>
        <div class="shop-details"><div>${escHtml(invoiceShop.address)}</div><div>Phone: ${escHtml(invoiceShop.phone)} · ${escHtml(invoiceShop.hours)}</div></div>
      </div><div class="invoice-label"><h2>Invoice</h2><p><strong>Bill No:</strong> B${sale.bill_no}</p><p><strong>Date:</strong> ${escHtml(dateText)}</p><p><strong>Channel:</strong> ${sale.source === "online" ? "Online order" : "Counter sale"}</p><span class="status ${statusClass}">${status}</span></div></header>
      <section class="details"><div class="detail-box"><h3>Billed to</h3><p><strong>${escHtml(sale.customer_name || "Walk-in customer")}</strong></p><p>Mobile: ${escHtml(sale.mobile || "—")}</p></div>
        <div class="detail-box"><h3>Order summary</h3><p>Items: ${sale.sale_items.reduce((sum, item) => sum + Number(item.quantity), 0)}</p><p>Payment status: <strong>${status}</strong></p></div></section>
      <table><thead>${itemHeaders}</thead><tbody>${rows || `<tr><td colspan="${format === "small" ? 2 : 4}">No items</td></tr>`}</tbody></table>
      <section class="summary"><div class="summary-row"><span>Subtotal</span><strong>${money(Number(sale.subtotal))}</strong></div>
        <div class="summary-row"><span>${sale.coupon_code ? `Coupon (${escHtml(sale.coupon_code)})` : `Discount (${Number(sale.discount_pct)}%)`}</span><strong>− ${money(discountAmount)}</strong></div>
        <div class="summary-row"><span>GST</span><strong>${money(Number(sale.tax_amount))}</strong></div>
        <div class="summary-row total"><span>Invoice total</span><strong>${money(Number(sale.total))}</strong></div>
        <div class="summary-row"><span>Amount paid</span><strong>${money(paid)}</strong></div>
        <div class="summary-row balance"><span>Balance due</span><strong>${money(due)}</strong></div>
      </section>
      <section class="payments"><h3>Payment details</h3>${paymentsMarkup}</section>
      <footer class="footer"><strong>Thank you for shopping with City Sports!</strong><br>Please retain this invoice for your records.</footer>
    </main><script>window.onload=()=>setTimeout(()=>window.print(),250)</script></body></html>`);
    printWindow.document.close();
    printWindow.focus();
  };

  function table(headers: string[], rows: ReactNode[][]) {
    return rows.length ? <div className="table-wrap"><table><thead><tr>{headers.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j}>{cell as ReactNode}</td>)}</tr>)}</tbody></table></div> : <div className="empty">No records yet.</div>;
  }
  const stat = (label: string, value: string | number, color = "") => <div className="card stat" key={label}><div className="label">{label}</div><div className={`value ${color}`}>{value}</div></div>;
  const filteredProducts = products.filter((p) => `${p.name} ${p.brand} ${p.category} ${p.variant} ${p.size} ${p.color} ${p.sku || ""}`.toLowerCase().includes(search.toLowerCase()));
  const customers = (() => {
    const map = new Map<string, { name: string; mobile: string; bills: number; total: number; paid: number }>();
    for (const sale of sales) if (sale.mobile && sale.status !== "cancelled") {
      const customer = map.get(sale.mobile) || { name: sale.customer_name, mobile: sale.mobile, bills: 0, total: 0, paid: 0 };
      customer.bills++; customer.total += Number(sale.total); customer.paid += paymentTotal(sale); if (sale.customer_name) customer.name = sale.customer_name;
      map.set(sale.mobile, customer);
    }
    return [...map.values()].sort((a, b) => (b.total - b.paid) - (a.total - a.paid));
  })();

  async function addExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    await action(async () => {
      const { error: expenseError } = await getSupabase().from("expenses").insert({
        shop_id: activeShop.id, expense_date: String(form.get("date")), category: String(form.get("category")),
        description: String(form.get("description") || ""), amount: Number(form.get("amount")),
      });
      if (expenseError) throw expenseError;
      element.reset(); await sync();
    }, "Expense saved.");
  }
  async function saveSupplier(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (role !== "owner") return;
    const supplier = {
      name: supplierDraft.name.trim(),
      mobile: supplierDraft.mobile.trim(),
      email: supplierDraft.email.trim(),
      address: supplierDraft.address.trim(),
    };
    if (!supplier.name) { setError("Supplier name is required."); return; }
    const supplierId = editingSupplierId;
    await action(async () => {
      if (supplierId) {
        const { error: updateError } = await getSupabase().from("suppliers").update(supplier)
          .eq("id", supplierId).eq("shop_id", activeShop.id);
        if (updateError) throw updateError;
      } else {
        const { error: insertError } = await getSupabase().from("suppliers").insert({ shop_id: activeShop.id, ...supplier });
        if (insertError) throw insertError;
      }
      await sync();
      setEditingSupplierId(null);
      setSupplierDraft(emptySupplierDraft);
    }, supplierId ? "Supplier updated." : "Supplier added.");
  }
  function editSupplier(supplier: Supplier) {
    if (role !== "owner") return;
    setEditingSupplierId(supplier.id);
    setSupplierDraft({ name: supplier.name, mobile: supplier.mobile, email: supplier.email, address: supplier.address });
    setError("");
  }
  function cancelSupplierEdit() {
    setEditingSupplierId(null);
    setSupplierDraft(emptySupplierDraft);
  }
  async function deleteSupplier(supplier: Supplier) {
    if (role !== "owner" || !confirm(`Delete supplier "${supplier.name}"?`)) return;
    await action(async () => {
      const { count, error: purchaseCheckError } = await getSupabase().from("purchases")
        .select("id", { count: "exact", head: true })
        .eq("shop_id", activeShop.id)
        .eq("supplier_id", supplier.id);
      if (purchaseCheckError) throw purchaseCheckError;
      if (count) throw new Error("This supplier has purchase history and cannot be deleted. Edit its details instead.");

      const { error: deleteError } = await getSupabase().from("suppliers").delete()
        .eq("id", supplier.id).eq("shop_id", activeShop.id);
      if (deleteError) throw deleteError;
      if (editingSupplierId === supplier.id) cancelSupplierEdit();
      await sync();
    }, "Supplier deleted.");
  }

  let content: ReactNode;
  if (tab === "dash") {
    const month = today().slice(0, 7);
    const monthSales = sales.filter((s) => s.sale_date.slice(0, 7) === month && s.status === "completed");
    const revenue = monthSales.reduce((a, s) => a + Number(s.total), 0);
    const cost = monthSales.reduce((a, s) => a + s.sale_items.reduce((b, i) => b + Number(i.unit_cost) * i.quantity, 0), 0);
    content = <>
      <div className="grid">{stat("Today sales", money(sales.filter((s) => s.status === "completed" && s.sale_date.slice(0, 10) === today()).reduce((a, s) => a + Number(s.total), 0)))}{stat("Month sales", money(revenue))}{stat("Gross profit", money(revenue - cost), "good")}{stat("Outstanding dues", money(dues), dues ? "bad" : "")}{stat("Stock value (cost)", money(products.reduce((a, p) => a + Number(p.purchase_price) * p.stock, 0)))}{stat("Low stock", lowProducts.length, lowProducts.length ? "warn" : "good")}</div>
      <div className="card"><h2>Low stock alert ({lowProducts.length})</h2>{table(["Product", "Category", "Stock", "Alert"], lowProducts.map((p) => [productLabel(p), p.category, <span className={`tag ${p.stock ? "low" : "out"}`}>{p.stock}</span>, p.low_stock_at]))}</div>
      <div className="card"><h2>Recent sales and online orders</h2>{table(["Bill", "Date", "Customer", "Channel", "Coupon", "Total", "Due"], sales.slice(0, 8).map((s) => [`B${s.bill_no}`, new Date(s.sale_date).toLocaleString(), s.customer_name || "Walk-in", s.source === "online" ? "Online" : "Counter", s.coupon_code ? `${s.coupon_code} (−${money(Number(s.coupon_discount))})` : "—", money(Number(s.total)), money(Math.max(0, Number(s.total) - paymentTotal(s)))]))}</div>
    </>;
  } else if (tab === "inbox") {
    const unread = adminNotifications.filter((notification) => !notification.read_at).length;
    content = <div className="card"><h2>Inbox {unread > 0 && <span className="tag low">{unread} new</span>}</h2>
      <p className="muted">New online orders are added here automatically for shop members.</p>
      {inboxError ? <p className="error">{inboxError}</p> : adminNotifications.length ? <div className="cs-admin-inbox">
        {adminNotifications.map((notification) => <article key={notification.id} className={`cs-admin-inbox-item${notification.read_at ? "" : " unread"}`}>
          <div><strong>{notification.title}</strong><small>{new Date(notification.created_at).toLocaleString()}</small></div>
          <p>{notification.body}</p>
          {notification.sale_id && <button className="btn alt small" onClick={() => void action(async () => {
            if (!notification.read_at) {
              const { error: readError } = await getSupabase().rpc("mark_app_notification_read", { p_notification_id: notification.id });
              if (readError) throw readError;
              setAdminNotifications((current) => current.map((item) => item.id === notification.id
                ? { ...item, read_at: new Date().toISOString() }
                : item));
            }
            setTab("orders");
          }, "Opening online orders.")}>Open order</button>}
        </article>)}
      </div> : <p className="muted">No new order notifications.</p>}
    </div>;
  } else if (tab === "inv") {
    content = <>
      {role === "owner" && <div className="card"><h2>Update existing products from stock list</h2>
        <p className="muted">Upload Stock_List.xlsx to preview matches. Matching uses product name, brand, size and colour. For unmatched rows, select an existing product, mark it Add as new, or leave it skipped. New products are never added automatically.</p>
        <div className="row"><div><label>Stock list (.xlsx, max 10 MB)</label><input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={busy} onChange={(event) => { void loadStockList(event.target.files?.[0]); event.currentTarget.value = ""; }} /></div></div>
        {stockListRows.length > 0 && <>
          <p>{stockListFileName}: {stockListRows.length} row(s) — {stockListRows.filter((row) => row.productId).length} existing match(es), {stockListRows.filter((row) => row.addAsNew).length} marked to add, {stockListRows.filter((row) => !row.productId && !row.addAsNew).length} skipped.</p>
          <div className="table-wrap"><table><thead><tr><th>File row</th><th>Stock-list product</th><th>Existing product (or skip)</th><th>Purchase</th><th>Selling</th><th>New stock</th></tr></thead><tbody>
            {stockListRows.map((row) => {
              const selectedProduct = products.find((product) => product.id === row.productId);
              return <tr key={row.rowNumber}>
                <td>{row.rowNumber}</td>
                <td>{row.name}<br /><small>{[row.brand, row.category, row.size, row.color].filter(Boolean).join(" · ") || "No variant details"}</small></td>
                <td><select aria-label={`Match stock-list row ${row.rowNumber}`} value={row.addAsNew ? "__new__" : row.productId} onChange={(event) => setStockListRows(stockListRows.map((item) => item.rowNumber === row.rowNumber ? { ...item, productId: event.target.value === "__new__" ? "" : event.target.value, addAsNew: event.target.value === "__new__" } : item))}>
                  <option value="">Skip — no existing match</option>
                  {!row.exactMatchExists && <option value="__new__">Add as new product</option>}
                  {products.map((product) => <option key={product.id} value={product.id}>{product.brand ? `${product.brand} · ` : ""}{productLabel(product)} · ${product.category || "No category"} · stock ${product.stock}</option>)}
                </select>
                {selectedProduct && <small className="muted">Current: purchase {money(Number(selectedProduct.purchase_price))} · selling {money(Number(selectedProduct.selling_price))} · stock {selectedProduct.stock}</small>}
                {row.addAsNew && <small className="muted">Defaults: variant/SKU blank, low-stock alert 5, active, no photos.</small>}</td>
                <td>{money(row.purchasePrice)}</td><td>{money(row.sellingPrice)}</td><td>{row.stock}</td>
              </tr>;
            })}
          </tbody></table></div>
          <p className="muted">Existing products update name, brand, category, size, colour, prices and stock. Stock changes are recorded in stock history. New products use the selected defaults; skipped rows stay unchanged.</p>
          <div className="actions"><button type="button" className="btn" disabled={busy || !stockListRows.some((row) => row.productId || row.addAsNew)} onClick={() => void applyStockList()}>Apply selected rows</button><button type="button" className="btn alt" disabled={busy} onClick={() => { setStockListRows([]); setStockListFileName(""); }}>Cancel preview</button></div>
        </>}
      </div>}
      {role === "owner" && <form className="card" onSubmit={addProduct}><h2>{editingProduct ? "Edit product" : "Add product"}</h2>
        <div className="row">
          <div><label>Product name</label><input required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></div>
          <div><label>Brand</label><input value={draft.brand} onChange={(e) => setDraft({ ...draft, brand: e.target.value })} /></div>
          <div><label>Section</label><select value={draft.section} onChange={(e) => setDraft({ ...draft, section: e.target.value === "nutrition" ? "nutrition" : "sports", category: "" })}><option value="sports">Sports</option><option value="nutrition">Nutrition</option></select></div>
          <div><label>Category</label><select value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })}><option value="">Select category</option>{(draft.section === "nutrition"
            ? nutritionCategories
            : [...new Set([...productCategories, ...products.filter((product) => product.section === "sports").map((product) => product.category.trim()).filter(Boolean)])]).map((item) => <option key={item} value={item}>{item}</option>)}</select></div>
          <div><label>Model / style (optional)</label><input value={draft.variant} onChange={(e) => setDraft({ ...draft, variant: e.target.value })} /></div>
          <div style={{ gridColumn: "1 / -1" }}><label>Product description (optional)</label><textarea rows={3} maxLength={1000} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} placeholder="Describe the product, features, materials or included accessories." /></div>
          <div><label>Size (optional)</label><input list="sports-product-sizes" value={draft.size} onChange={(e) => setDraft({ ...draft, size: e.target.value })} /><datalist id="sports-product-sizes">{productSizes.map((item) => <option key={item} value={item} />)}</datalist></div>
          <div><label>Colour (optional)</label><input list="sports-product-colors" value={draft.color} onChange={(e) => setDraft({ ...draft, color: e.target.value })} /><datalist id="sports-product-colors">{productColors.map((item) => <option key={item} value={item} />)}</datalist></div>
          <div><label>SKU / Barcode (optional)</label><input value={draft.sku || ""} onChange={(e) => setDraft({ ...draft, sku: e.target.value })} /></div>
          <div><label>Purchase price (₹)</label><input type="number" min="0" step="0.01" value={draft.purchase_price} onChange={(e) => setDraft({ ...draft, purchase_price: Number(e.target.value) })} /></div>
          <div><label>Selling price (₹)</label><input type="number" min="0" step="0.01" value={draft.selling_price} onChange={(e) => setDraft({ ...draft, selling_price: Number(e.target.value) })} /></div>
          <div><label>MRP / original price (₹, optional)</label><input type="number" min={draft.selling_price} step="0.01" value={draft.mrp ?? ""} onChange={(e) => setDraft({ ...draft, mrp: e.target.value === "" ? null : Number(e.target.value) })} /></div>
          <div><label>{editingProduct ? "Current stock (adjust below)" : "Opening stock for this size/colour"}</label><input type="number" min="0" disabled={!!editingProduct} value={draft.stock} onChange={(e) => setDraft({ ...draft, stock: Number(e.target.value) })} /></div>
          <div><label>Low-stock alert below</label><input type="number" min="0" value={draft.low_stock_at} onChange={(e) => setDraft({ ...draft, low_stock_at: Number(e.target.value) })} /></div>
          <div className="product-photo-field"><label>Product photos (up to 8 · JPG, PNG or WebP · max 5 MB each)</label><input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(e) => setImageFiles(Array.from(e.target.files || []))} />{imageFiles.length > 0 && <small className="muted">{imageFiles.length} new photo{imageFiles.length === 1 ? "" : "s"} selected; existing photos will be kept.</small>}<div className="product-photo-previews">{productImages(draft).map((image) => <div className="product-photo-preview" key={image}><img className="product-preview" src={image} alt="Product photo" /><button type="button" className="btn alt small" onClick={() => { const images = productImages(draft).filter((current) => current !== image); setDraft({ ...draft, image_gallery: images, image_path: images[0] || null }); }}>Remove</button></div>)}</div></div>
        </div><p className="muted">Each size/colour combination has its own stock. Add each combination as a separate inventory item using the same product name.</p><div className="actions"><button className="btn" disabled={busy}>{editingProduct ? "Save changes" : "Add product"}</button>{editingProduct && <button type="button" className="btn alt" onClick={() => { setDraft(emptyDraft); setImageFiles([]); setEditingProduct(null); }}>Cancel</button>}</div>
      </form>}
      <div className="card"><div className="bar"><input placeholder="Search name, brand, category, SKU..." value={search} onChange={(e) => setSearch(e.target.value)} />{stat("Products", products.length)}</div>
        {table(role === "owner" ? ["Product", "Brand / category", "SKU / Barcode", "Cost", "Price", "MRP", "Stock", "Actions"] : ["Product", "Brand / category", "SKU / Barcode", "Price", "Stock"], filteredProducts.map((p) => {
          const firstImage = productImages(p)[0];
          const cells: ReactNode[] = [<>{firstImage && <img className="product-thumb" src={firstImage} alt="" />}<b>{productLabel(p)}</b>{!p.active && <span className="tag low">Inactive</span>}</>, `${p.brand || "—"} · ${p.category || "—"}`, `${p.sku || "—"}`];
          if (role === "owner") cells.push(money(Number(p.purchase_price)));
          cells.push(money(Number(p.selling_price)));
          if (role === "owner") cells.push(p.mrp == null ? "—" : money(Number(p.mrp)));
          cells.push(<span className={`tag ${p.stock === 0 ? "out" : p.stock <= p.low_stock_at ? "low" : ""}`}>{p.stock}</span>);
          if (role === "owner") cells.push(<div className="actions"><button className="btn alt small" onClick={() => startEditProduct(p)}>Edit</button><button className="btn alt small" onClick={() => void action(async () => { const { error: updateError } = await getSupabase().from("products").update({ active: !p.active }).eq("id", p.id); if (updateError) throw updateError; await sync(); }, p.active ? "Product hidden." : "Product activated.")}>{p.active ? "Hide" : "Activate"}</button></div>);
          return cells;
        }))}
      </div>
    </>;
  } else if (tab === "orders") {
    const openOrders = onlineOrders.filter((order) => !["delivered", "cancelled"].includes(order.fulfillment_status));
    const visibleOrders = orderFilter === "open" ? openOrders : onlineOrders;
    content = <>
      <div className="card">
        <h2>Online orders</h2>
        <p className="muted">Review customer details, confirm stock, then move each order through preparation, delivery or pickup. Stock is deducted only when confirmed.</p>
        <div className="order-list-toolbar">
          <div className="order-count"><b>{openOrders.length}</b><span>open orders</span></div>
          <div className="actions">
            <button className={`btn small ${orderFilter === "open" ? "" : "alt"}`} onClick={() => setOrderFilter("open")}>Open ({openOrders.length})</button>
            <button className={`btn small ${orderFilter === "all" ? "" : "alt"}`} onClick={() => setOrderFilter("all")}>All ({onlineOrders.length})</button>
            <button className="btn alt small" disabled={busy} onClick={() => void action(sync)}>Refresh orders</button>
          </div>
        </div>
      </div>
      {ordersLoading ? <div className="card empty">Loading online orders…</div> : visibleOrders.length ? <div className="online-order-list">{visibleOrders.map((order) => {
        const paidAmount = paymentTotal(order);
        const dueAmount = Math.max(0, Number(order.total) - paidAmount);
        const saleDate = new Date(order.sale_date);
        const dateLabel = Number.isNaN(saleDate.getTime())
          ? "—"
          : saleDate.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
        const addressParts = [
          order.delivery_address,
          order.delivery_area,
          order.delivery_landmark && `Near ${order.delivery_landmark}`,
          order.delivery_city,
          order.delivery_postal_code,
        ].filter(Boolean);
        const mapQuery = order.delivery_latitude !== null && order.delivery_longitude !== null
          ? `${order.delivery_latitude},${order.delivery_longitude}`
          : addressParts.join(", ");
        const nextStatus = nextOrderStatus(order);
        const canCancel = ["pending", "confirmed", "preparing", "ready"].includes(order.fulfillment_status);
        const customerMessage = `Hello ${order.customer_name}, update for City Sports order B${order.bill_no}: ${fulfillmentLabels[order.fulfillment_status]}.`;
        return <article className="online-order-card" key={order.id}>
          <header className="online-order-heading">
            <div><b>Order B{order.bill_no} · #{order.id.slice(0, 8).toUpperCase()}</b><small>{dateLabel}</small></div>
            <span className={`tag ${order.fulfillment_status === "pending" ? "low" : order.fulfillment_status === "cancelled" ? "out" : order.fulfillment_status === "delivered" ? "" : "blue"}`}>{fulfillmentLabels[order.fulfillment_status]}</span>
          </header>
          <div className="online-order-grid">
            <section>
              <h3>Customer</h3>
              <b>{order.customer_name || "—"}</b>
              <a href={`tel:${order.mobile}`}>{order.mobile}</a>
              {order.customer_email && <a href={`mailto:${order.customer_email}`}>{order.customer_email}</a>}
            </section>
            <section>
              <h3>{order.delivery_type === "delivery" ? "Delivery address" : "Fulfillment"}</h3>
              {order.delivery_type === "delivery" ? <>
                <p>{addressParts.length ? addressParts.join(", ") : "Address not provided on this older order."}</p>
                {mapQuery && <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`} target="_blank" rel="noreferrer">Open map ↗</a>}
                {order.delivery_instructions && <small>Instructions: {order.delivery_instructions}</small>}
              </> : <p>Store pickup · payment at pickup</p>}
            </section>
            <section>
              <h3>Items</h3>
              <ul className="online-order-items">{order.sale_items.map((item) => <li key={item.id}>
                <span>{item.product_name} × {item.quantity}</span><b>{money(Number(item.unit_price) * item.quantity)}</b>
              </li>)}</ul>
              {order.coupon_code && <small>Coupon {order.coupon_code} · −{money(Number(order.coupon_discount))}</small>}
            </section>
            <section>
              <h3>Payment</h3>
              <b>{money(Number(order.total))}</b>
              <small>Preferred: {order.payment_preference.toUpperCase()} · Received: {money(paidAmount)}</small>
              <small className={dueAmount ? "bad" : "good"}>Due: {money(dueAmount)}</small>
            </section>
          </div>
          <footer className="online-order-actions">
            {order.fulfillment_status === "pending" && <button className="btn" disabled={busy} onClick={() => void action(async () => {
              const { error: confirmError } = await getSupabase().rpc("confirm_variant_online_order", { p_sale_id: order.id });
              if (confirmError) throw confirmError;
              await sync();
              await notifyCustomerOrderStatus(order.id, "confirmed");
            }, "Order confirmed; stock deducted.")}>Confirm order</button>}
            {nextStatus && <button className="btn" disabled={busy} onClick={() => void action(async () => {
              const { error: statusError } = await getSupabase().rpc("update_online_order_status", {
                p_sale_id: order.id,
                p_next_status: nextStatus,
              });
              if (statusError) throw statusError;
              await sync();
              await notifyCustomerOrderStatus(order.id, nextStatus);
            }, `Order marked ${fulfillmentLabels[nextStatus].toLowerCase()}.`)}>{nextOrderActionLabel(order)}</button>}
            {canCancel && <button className="btn red small" disabled={busy || paidAmount > 0} title={paidAmount > 0 ? "Refund the recorded payment before cancelling." : undefined} onClick={() => {
              if (!confirm(`Cancel order B${order.bill_no}?${order.fulfillment_status === "pending" ? "" : " Deducted stock will be returned to inventory."}`)) return;
              void action(async () => {
                const { error: cancelError } = await getSupabase().rpc("update_online_order_status", {
                  p_sale_id: order.id,
                  p_next_status: "cancelled",
                });
                if (cancelError) throw cancelError;
                await sync();
                await notifyCustomerOrderStatus(order.id, "cancelled");
              }, "Order cancelled.");
            }}>Cancel order</button>}
            {order.fulfillment_status === "delivered" && dueAmount > 0 && <button className="btn alt small" disabled={busy} onClick={() => void receivePayment(order)}>Record payment</button>}
            <button className="btn alt small" disabled={busy} onClick={() => void sendCustomerNotification(order)}>Send customer notification</button>
            {order.mobile && <a className="btn alt small" href={`https://wa.me/91${encodeURIComponent(order.mobile)}?text=${encodeURIComponent(customerMessage)}`} target="_blank" rel="noreferrer">Message customer</a>}
          </footer>
        </article>;
      })}</div> : <div className="card empty">{orderFilter === "open" ? "No open online orders." : "No online orders received yet."}</div>}
    </>;
  } else if (tab === "photos") {
    const missingPhotos = products.filter((product) => productImages(product).length === 0);
    content = <><div className="card"><h2>Bulk photo upload</h2><p className="muted">{missingPhotos.length} product(s) currently have no photo.</p>
      {missingPhotos.length ? <div className="table-wrap"><table><thead><tr><th>Product</th><th>Section</th><th>Category</th><th>Quick upload</th></tr></thead><tbody>
        {missingPhotos.map((product) => <tr key={product.id}><td><b>{productLabel(product)}</b></td><td>{product.section || "sports"}</td><td>{product.category || "—"}</td><td><div className="actions">
          <label className="btn alt small">Camera<input type="file" accept="image/*" capture="environment" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) void action(async () => {
            const compressed = await compressAdminProductImage(file);
            const { data: { session }, error: sessionError } = await getSupabase().auth.getSession();
            if (sessionError || !session) throw new Error("Sign in again.");
            const form = new FormData(); form.append("files", compressed); form.set("shopId", activeShop.id); form.set("productId", product.id);
            const response = await fetch("/api/cloudinary/product-image", { method: "POST", headers: { Authorization: `Bearer ${session.access_token}` }, body: form });
            if (!response.ok) throw new Error("Photo upload failed.");
            await sync();
          }, "Photo uploaded."); event.target.value = ""; }} /></label>
          <label className="btn alt small">Gallery<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) void action(async () => {
            const compressed = await compressAdminProductImage(file);
            const { data: { session }, error: sessionError } = await getSupabase().auth.getSession();
            if (sessionError || !session) throw new Error("Sign in again.");
            const form = new FormData(); form.append("files", compressed); form.set("shopId", activeShop.id); form.set("productId", product.id);
            const response = await fetch("/api/cloudinary/product-image", { method: "POST", headers: { Authorization: `Bearer ${session.access_token}` }, body: form });
            if (!response.ok) throw new Error("Photo upload failed.");
            await sync();
          }, "Photo uploaded."); event.target.value = ""; }} /></label>
        </div></td></tr>)}
      </tbody></table></div> : <p>No photo-less products.</p>}
    </div></>;
  } else if (tab === "sell") {
    content = <div className="card"><h2>Counter billing</h2><div className="row"><div><label>Search product / SKU / scan barcode</label><input value={billSearch} onChange={(e) => setBillSearch(e.target.value)} placeholder="Type name or scan barcode" /></div><div style={{ gridColumn: "span 2" }}><label>Product</label><select value="" onChange={(e) => addItemTo(cart, setCart, e.target.value)}><option value="">Select product…</option>{products.filter((p) => p.active && p.stock > 0 && `${p.name} ${p.brand} ${p.sku || ""} ${p.size} ${p.color}`.toLowerCase().includes(billSearch.toLowerCase())).map((p) => <option key={p.id} value={p.id}>{productLabel(p)} · {money(Number(p.selling_price))} ({p.stock} left)</option>)}</select></div></div>
      {table(["Item", "Rate", "Qty", "Amount", ""], cart.map((row) => { const p = products.find((x) => x.id === row.product_id)!; return [productLabel(p), money(Number(p.selling_price)), <input aria-label="Quantity" type="number" min="1" max={p.stock} value={row.quantity} onChange={(e) => setCart(cart.map((x) => x.product_id === p.id ? { ...x, quantity: Math.max(1, Math.min(p.stock, Number(e.target.value))) } : x))} />, money(Number(p.selling_price) * row.quantity), <button className="btn red small" onClick={() => setCart(cart.filter((x) => x.product_id !== p.id))}>Remove</button>]; }))}
      {cart.length > 0 && <><div className="row" style={{ marginTop: 12 }}>
        <div><label>Customer name</label><input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Walk-in" /></div>
        <div><label>Mobile (required for dues)</label><input inputMode="numeric" maxLength={10} value={mobile} onChange={(e) => setMobile(e.target.value)} /></div>
        <div><label>Discount (%)</label><input type="number" min="0" max="100" value={discount} onChange={(e) => setDiscount(Number(e.target.value))} /></div>
        <div><label>Payment method</label><select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>{["Cash", "UPI", "Card"].map((m) => <option key={m}>{m}</option>)}</select></div>
        <div><label>Amount received (₹)</label><input type="number" min="0" step="0.01" max={billTotal} value={paid} onChange={(e) => setPaid(Number(e.target.value))} /></div>
      </div><p>Subtotal {money(cartTotal)} · GST {shop.gst_enabled ? `${shop.gst_rate}%: ${money(saleTax)}` : "off"} · <span className="total">Total {money(billTotal)}</span></p>
      <div className="actions"><button className="btn" disabled={busy} onClick={() => setPaid(billTotal)}>Mark fully paid</button><button className="btn" disabled={busy} onClick={() => void finishSale()}>Complete bill</button><button className="btn alt" onClick={() => setCart([])}>Clear</button></div>
      <p className="muted">Unpaid/part-paid bills require a valid 10-digit Indian mobile number. GST is calculated at the configured shop rate.</p></>}</div>;
  } else if (tab === "sales") {
    const activeSales = sales.filter((s) => s.source === "counter" && s.status !== "cancelled");
    content = <div className="card"><h2>Counter sales</h2><p className="muted">Online customer orders are managed separately in Online orders.</p>
      {editingSale && <div className="card"><h2>Edit bill B{editingSale.bill_no}</h2><div className="row"><div><label>Customer name</label><input value={editCustomer} onChange={(e) => setEditCustomer(e.target.value)} /></div><div><label>Mobile</label><input inputMode="numeric" maxLength={10} value={editMobile} onChange={(e) => setEditMobile(e.target.value)} /></div><div><label>Discount (%)</label><input type="number" min="0" max="100" value={editDiscount} onChange={(e) => setEditDiscount(Number(e.target.value))} /></div></div>
        {table(["Product", "Available", "Bill quantity", ""], editItems.map((row) => { const p = products.find((item) => item.id === row.product_id); return [p?.name || "Removed product", p ? p.stock + (editingSale.sale_items.find((item) => item.product_id === p.id)?.quantity || 0) : "—", <input type="number" min="0" value={row.quantity} onChange={(e) => { const quantity = Math.max(0, Number(e.target.value)); setEditItems(editItems.map((item) => item.product_id === row.product_id ? { ...item, quantity } : item)); }} />, <button className="btn red small" onClick={() => setEditItems(editItems.filter((item) => item.product_id !== row.product_id))}>Remove</button>]; }))}
        <div className="actions"><button className="btn" disabled={busy || !editItems.some((item) => item.quantity > 0)} onClick={() => void saveSaleEdit()}>Save bill changes</button><button className="btn alt" onClick={() => setEditingSale(null)}>Cancel</button></div>
      </div>}
      {table(["Bill", "Date", "Customer", "Channel", "Items", "Coupon", "Total", "Paid / due", "Actions"], activeSales.map((s) => {
        const got = paymentTotal(s), due = Math.max(0, Number(s.total) - got);
        const saleDate = new Date(s.sale_date);
        const saleDateText = Number.isNaN(saleDate.getTime()) ? "—" : saleDate.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
        const paymentStatus = due <= 0 ? "Paid" : got > 0 ? "Part paid" : "Unpaid";
        const whatsapp = `*CITY SPORTS* · ${invoiceShop.phone}\nBill B${s.bill_no} · ${saleDateText}\nCustomer: ${s.customer_name || "Walk-in"}${s.mobile ? ` · ${s.mobile}` : ""}\nItems: ${s.sale_items.map((i) => `${i.product_name} ×${i.quantity}`).join(", ")}\nTotal: ${money(Number(s.total))} · Paid: ${money(got)} · Due: ${money(Math.max(0, due))} (${paymentStatus})\nThank you for shopping with City Sports!`;
        return [
          <>B{s.bill_no}{s.status === "pending" && <span className="tag low">New order</span>}</>,
          saleDateText,
          <>{s.customer_name || "Walk-in"}<br /><small>{s.mobile}</small></>,
          s.source === "online" ? "Online" : "Counter",
          s.sale_items.map((i) => `${i.product_name} × ${i.quantity}`).join(", "),
          s.coupon_code ? `${s.coupon_code} (−${money(Number(s.coupon_discount))})` : "—",
          money(Number(s.total)),
          <>{money(got)} / <span className={due ? "bad" : "good"}>{money(due)}</span></>,
          <div className="actions">
            {due > 0 && <button className="btn alt small" onClick={() => void receivePayment(s)}>Receive</button>}
            {s.mobile && <a className="btn alt small" target="_blank" rel="noreferrer" href={`https://wa.me/${encodeURIComponent(`91${s.mobile}`)}?text=${encodeURIComponent(whatsapp)}`}>WhatsApp bill</a>}
            <button className="btn alt small" onClick={() => printSale(s, "small")}>Small PDF</button>
            {role === "owner" && s.source === "counter" && s.status === "completed" && <>
              <button className="btn alt small" onClick={() => startEditSale(s)}>Edit</button>
              <button className="btn red small" onClick={() => void deleteSale(s)}>Delete</button>
            </>}
            <button className="btn alt small" onClick={() => printSale(s, "a4")}>Print A4</button>
          </div>,
        ];
      }))}
    </div>;
  } else if (tab === "buy") {
    content = <>    <form className="card" onSubmit={addPurchase}><h2>Purchase entry · stock-in</h2><div className="row"><div><label>Supplier</label><select value={purchaseSupplier} onChange={(e) => setPurchaseSupplier(e.target.value)}><option value="">Walk-in / choose supplier</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div><div><label>Add product</label><select value="" onChange={(e) => addPurchaseItem(e.target.value)}><option value="">Select product…</option>{products.map((p) => <option key={p.id} value={p.id}>{productLabel(p)} · cost {money(Number(p.purchase_price))}</option>)}</select></div></div>
    {table(["Product", "Quantity", "Unit cost", "Line total", ""], purchaseLines.map((row) => { const p = products.find((x) => x.id === row.product_id)!; const unitCost = row.unit_cost || 0; return [productLabel(p), <input type="number" min="1" value={row.quantity} onChange={(e) => setPurchaseLines(purchaseLines.map((x) => x.product_id === p.id ? { ...x, quantity: Math.max(1, Number(e.target.value)) } : x))} />, <input type="number" min="0" step="0.01" value={unitCost} onChange={(e) => setPurchaseLines(purchaseLines.map((x) => x.product_id === p.id ? { ...x, unit_cost: Number(e.target.value) } : x))} />, money(unitCost * row.quantity), <button type="button" className="btn red small" onClick={() => setPurchaseLines(purchaseLines.filter((x) => x.product_id !== p.id))}>Remove</button>]; }))}
      <div className="row" style={{ marginTop: 10 }}><div><label>Amount paid now (₹)</label><input type="number" min="0" value={purchasePaid} onChange={(e) => setPurchasePaid(Number(e.target.value))} /></div></div><button className="btn" disabled={busy || !purchaseLines.length}>Save purchase and add stock</button></form>
      <div className="card"><h2>Purchase history &amp; supplier dues</h2>{table(["Date", "Supplier", "Purchase total", "Paid", "Due", ""], purchases.map((p) => { const due = Number(p.total) - purchasePaidTotal(p); return [p.purchase_date, p.suppliers?.name || "—", money(Number(p.total)), money(purchasePaidTotal(p)), money(Math.max(0, due)), due > 0 ? <button className="btn alt small" onClick={() => { const raw = prompt(`Supplier payment (due ${money(due)})`, String(due)); if (!raw) return; void action(async () => { const { error: payError } = await getSupabase().rpc("receive_supplier_payment", { p_purchase_id: p.id, p_amount: Number(raw) }); if (payError) throw payError; await sync(); }, "Supplier payment recorded."); }}>Pay</button> : "—"]; }))}</div></>;
  } else if (tab === "stock") {
    content = <>{role === "owner" && <div className="card"><h2>Damaged / returned / manual stock adjustment</h2><p className="muted">Use negative quantity for damaged stock, positive quantity for returned goods; the stock movement is recorded in the audit list.</p>
      <form onSubmit={(event) => { event.preventDefault(); const element = event.currentTarget; const f = new FormData(element); const pid = String(f.get("product")); const qty = Number(f.get("quantity")); const reason = String(f.get("reason")); const note = String(f.get("note") || ""); void action(async () => { const { error: adjustError } = await getSupabase().rpc("adjust_stock", { p_shop_id: activeShop.id, p_product_id: pid, p_delta: reason === "damage" ? -Math.abs(qty) : Math.abs(qty), p_reason: reason, p_note: note }); if (adjustError) throw adjustError; element.reset(); await sync(); }, "Stock movement recorded."); }}>
        <div className="row"><div><label>Product</label><select name="product" required>{products.map((p) => <option key={p.id} value={p.id}>{productLabel(p)} · {p.stock} in stock</option>)}</select></div><div><label>Reason</label><select name="reason"><option value="damage">Damaged (reduce stock)</option><option value="return">Returned goods (add stock)</option><option value="manual">Manual correction (add stock)</option></select></div><div><label>Quantity</label><input name="quantity" type="number" min="1" required /></div><div><label>Note</label><input name="note" /></div><button className="btn">Record adjustment</button></div>
      </form></div>}
      <div className="card"><h2>Stock movement history</h2>{table(["Date", "Product", "Change", "Reason", "Note"], movements.map((m) => [new Date(m.created_at).toLocaleString(), m.product_name, <span className={m.quantity_delta < 0 ? "bad" : "good"}>{m.quantity_delta > 0 ? "+" : ""}{m.quantity_delta}</span>, m.reason.replace("_", " "), m.note || "—"]))}</div></>;
  } else if (tab === "customers") {
    content =     <div className="card"><h2>Customers &amp; outstanding dues</h2>{table(["Customer", "Mobile", "Bills", "Total purchases", "Outstanding", "Action"], customers.map((c) => { const due = c.total - c.paid; return [c.name || "—", c.mobile, c.bills, money(c.total), <span className={due ? "bad" : "good"}>{money(due)}</span>, due > 0 ? <a className="btn alt small" target="_blank" rel="noreferrer" href={`https://wa.me/91${encodeURIComponent(c.mobile)}?text=${encodeURIComponent(`Hello ${c.name || ""}, your pending balance at ${activeShop.name} is ${money(due)}.`)}`}>WhatsApp reminder</a> : "—"]; }))}</div>;
  } else if (tab === "reviews") {
    content = <div className="card"><h2>Product reviews</h2><p className="muted">Moderate customer-submitted reviews. Ratings and comments cannot be changed here.</p>
      {reviews.length ? <div className="cs-admin-reviews">{reviews.map((review) => <article key={review.id} className="cs-admin-review">
        <div><b>{review.product?.name || "Product"}</b><span className="cs-review-rating" aria-label={`${review.rating} out of 5 stars`}>{"★".repeat(review.rating)}{"☆".repeat(5 - review.rating)}</span></div>
        <p>{review.name || "Guest"} · {new Date(review.created_at).toLocaleDateString()} · <span className="tag">{review.status}</span></p>
        {review.comment && <blockquote>{review.comment}</blockquote>}
        <div className="actions">
          {review.status !== "approved" && <button className="btn small" disabled={busy} onClick={() => void moderateReview(review.id, "approve")}>Approve</button>}
          {review.status !== "hidden" && <button className="btn alt small" disabled={busy} onClick={() => void moderateReview(review.id, "hide")}>Hide</button>}
          <button className="btn red small" disabled={busy} onClick={() => { if (confirm("Delete this review permanently?")) void moderateReview(review.id, "delete"); }}>Delete</button>
        </div>
      </article>)}</div> : <p className="muted">No reviews have been submitted yet.</p>}
    </div>;
  } else if (tab === "suppliers") {
    content = <>{role === "owner" && <form className="card" onSubmit={(event) => void saveSupplier(event)}>
      <h2>{editingSupplierId ? "Edit supplier" : "Add supplier"}</h2>
      <div className="row">
        <div><label>Name</label><input value={supplierDraft.name} onChange={(event) => setSupplierDraft({ ...supplierDraft, name: event.target.value })} required /></div>
        <div><label>Mobile</label><input value={supplierDraft.mobile} onChange={(event) => setSupplierDraft({ ...supplierDraft, mobile: event.target.value })} /></div>
        <div><label>Email</label><input type="email" value={supplierDraft.email} onChange={(event) => setSupplierDraft({ ...supplierDraft, email: event.target.value })} /></div>
        <div><label>Address</label><input value={supplierDraft.address} onChange={(event) => setSupplierDraft({ ...supplierDraft, address: event.target.value })} /></div>
        <div className="actions">
          <button className="btn" disabled={busy}>{editingSupplierId ? "Save changes" : "Save supplier"}</button>
          {editingSupplierId && <button className="btn alt" type="button" onClick={cancelSupplierEdit}>Cancel</button>}
        </div>
      </div>
    </form>}
      <div className="card"><h2>Suppliers &amp; balances</h2>{table(
        role === "owner" ? ["Supplier", "Mobile", "Purchases", "Outstanding", "Actions"] : ["Supplier", "Mobile", "Purchases", "Outstanding"],
        suppliers.map((supplier) => {
          const list = purchases.filter((purchase) => purchase.supplier_id === supplier.id);
          const due = list.reduce((sum, purchase) => sum + Number(purchase.total) - purchasePaidTotal(purchase), 0);
          const row: ReactNode[] = [supplier.name, supplier.mobile || "—", list.length, <span className={due ? "bad" : ""}>{money(due)}</span>];
          if (role === "owner") row.push(<div className="actions">
            <button className="btn alt small" type="button" onClick={() => editSupplier(supplier)}>Edit</button>
            <button className="btn red small" type="button" disabled={busy || list.length > 0} title={list.length > 0 ? "Suppliers with purchase history cannot be deleted." : undefined} onClick={() => void deleteSupplier(supplier)}>Delete</button>
          </div>);
          return row;
        }),
      )}</div></>;
  } else if (tab === "expenses") {
    content = <><form className="card" onSubmit={addExpense}><h2>Add expense</h2><div className="row"><div><label>Date</label><input name="date" type="date" defaultValue={today()} required /></div><div><label>Category</label><select name="category">{["Rent", "Salary", "Electricity", "Transport", "Marketing", "Other"].map((x) => <option key={x}>{x}</option>)}</select></div><div><label>Note</label><input name="description" /></div><div><label>Amount (₹)</label><input name="amount" type="number" min="0.01" step="0.01" required /></div><button className="btn">Add expense</button></div></form>
      <div className="card"><h2>Expense records</h2>{table(["Date", "Category", "Note", "Amount", ""], expenses.map((e) => [e.expense_date, e.category, e.description || "—", money(Number(e.amount)), <button className="btn red small" onClick={() => { if (confirm("Delete this expense?")) void action(async () => { const { error: deleteError } = await getSupabase().from("expenses").delete().eq("id", e.id); if (deleteError) throw deleteError; await sync(); }); }}>Delete</button>]))}</div></>;
  } else if (tab === "reports") {
    const start = reportPeriod === "day" ? today() : reportPeriod === "week" ? new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10) : today().slice(0, 7);
    const periodSales = sales.filter((s) => s.status === "completed" && (reportPeriod === "month" ? s.sale_date.slice(0, 7) === start : s.sale_date.slice(0, 10) >= start));
    const profitRows = new Map<string, { name: string; sold: number; revenue: number; profit: number }>(products.map((p): [string, { name: string; sold: number; revenue: number; profit: number }] => [p.id, { name: productLabel(p), sold: 0, revenue: 0, profit: 0 }]));
    periodSales.forEach((s) => s.sale_items.forEach((i) => { const key = i.product_id || i.product_name; const p = profitRows.get(key) || { name: i.product_name, sold: 0, revenue: 0, profit: 0 }; p.sold += i.quantity; p.revenue += i.quantity * Number(i.unit_price); p.profit += i.quantity * (Number(i.unit_price) - Number(i.unit_cost)); profitRows.set(key, p); }));
    const ranking = [...profitRows.values()].sort((a, b) => b.sold - a.sold);
    const categorySales = new Map<string, number>();
    const brandSales = new Map<string, number>();
    periodSales.forEach((s) => s.sale_items.forEach((i) => { const product = products.find((p) => p.id === i.product_id); const cat = product?.category || "Other"; const brand = product?.brand || "Other"; categorySales.set(cat, (categorySales.get(cat) || 0) + i.quantity * Number(i.unit_price)); brandSales.set(brand, (brandSales.get(brand) || 0) + i.quantity * Number(i.unit_price)); }));
    const periodExpenses = expenses.filter((e) => reportPeriod === "month" ? e.expense_date.slice(0, 7) === start : e.expense_date >= start).reduce((a, e) => a + Number(e.amount), 0);
    const periodRevenue = periodSales.reduce((a, s) => a + Number(s.total), 0);
    const periodCost = periodSales.reduce((a, s) => a + s.sale_items.reduce((b, i) => b + i.quantity * Number(i.unit_cost), 0), 0);
    content = <><div className="card"><div className="bar"><h2>Sales &amp; profit reports</h2><select value={reportPeriod} onChange={(e) => setReportPeriod(e.target.value)}><option value="day">Today</option><option value="week">Last 7 days</option><option value="month">This month</option></select></div><div className="grid">{stat("Bills", periodSales.length)}{stat("Sales", money(periodRevenue))}{stat("Gross profit", money(periodRevenue - periodCost), "good")}{stat("Expenses", money(periodExpenses), "warn")}{stat("Stock value", money(products.reduce((a, p) => a + p.stock * Number(p.purchase_price), 0)))}{stat("Low-stock products", lowProducts.length, lowProducts.length ? "bad" : "")}</div></div>
      <div className="card"><h2>Best sellers</h2>{table(["Product", "Units sold", "Sales", "Gross profit"], ranking.slice(0, 10).map((p) => [p.name, p.sold, money(p.revenue), money(p.profit)]))}</div>
      <div className="card"><h2>Slow movers</h2>{table(["Product", "Units sold", "Sales"], [...ranking].reverse().slice(0, 10).map((p) => [p.name, p.sold, money(p.revenue)]))}</div>
      <div className="card"><h2>Category-wise sales</h2>{table(["Category", "Sales"], [...categorySales.entries()].sort((a, b) => b[1] - a[1]).map(([category, value]) => [category, money(value)]))}</div>
      <div className="card"><h2>Brand-wise sales</h2>{table(["Brand", "Sales"], [...brandSales.entries()].sort((a, b) => b[1] - a[1]).map(([brand, value]) => [brand, money(value)]))}</div>
      <div className="card"><h2>Expenses in period</h2><p className="total">{money(periodExpenses)}</p></div></>;
  } else {
    const backup = async () => {
      await action(async () => {
        const results = await Promise.all([
          getSupabase().from("products").select("*").eq("shop_id", activeShop.id),
          getSupabase().from("product_variants").select("*").eq("shop_id", activeShop.id),
          getSupabase().rpc("list_shop_sales_with_variants", { p_shop_id: activeShop.id }),
          getSupabase().from("purchases").select("*,purchase_items(*),supplier_payments(amount,paid_at)").eq("shop_id", activeShop.id),
          getSupabase().from("suppliers").select("*").eq("shop_id", activeShop.id),
          getSupabase().from("expenses").select("*").eq("shop_id", activeShop.id),
          getSupabase().from("stock_movements").select("*").eq("shop_id", activeShop.id),
          getSupabase().from("product_reviews").select("id,product_id,rating,name,comment,status,created_at"),
        ]);
        const failed = results.find((result) => result.error);
        if (failed?.error) throw failed.error;
        const data = {
          shop: activeShop,
          products: results[0].data || [],
          product_variants: results[1].data || [],
          sales: results[2].data || [],
          purchases: results[3].data || [],
          suppliers: results[4].data || [],
          expenses: results[5].data || [],
          stock_movements: results[6].data || [],
          product_reviews: results[7].data || [],
        };
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "sportshub-backup.json";
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }, "Backup downloaded.");
    };
    const restoreBackup = async (file: File | undefined) => {
      if (!file) return;
      let data: unknown;
      try { data = JSON.parse(await file.text()); }
      catch { setError("Backup file is not valid JSON."); return; }
      if (!confirm("Replace all current products, sales, purchases, suppliers, stock movements and expenses with this backup?")) return;
      await action(async () => {
        const { error: restoreError } = await getSupabase().rpc("restore_shop_backup_with_variants", { p_shop_id: activeShop.id, p_data: data });
        if (restoreError) throw restoreError;
        const { data: updatedShop, error: shopError } = await getSupabase().from("shops").select("*").eq("id", activeShop.id).single();
        if (shopError) throw shopError;
        setShop(updatedShop as Shop);
        await refresh();
      }, "Backup restored.");
    };
    content = <><div className="card"><h2>Marketplace &amp; GST settings</h2><form onSubmit={(event) => { event.preventDefault(); const f = new FormData(event.currentTarget); void action(async () => { const { error: saveError } = await getSupabase().from("shops").update({ name: String(f.get("name")), gst_enabled: f.get("gst_enabled") === "on", gst_rate: Number(f.get("gst_rate")), online_enabled: f.get("online_enabled") === "on" }).eq("id", activeShop.id); if (saveError) throw saveError; const { data, error: getError } = await getSupabase().from("shops").select("*").eq("id", activeShop.id).single(); if (getError) throw getError; setShop(data as Shop); }, "Settings saved."); }}>
        <div className="row"><div><label>Store name</label><input name="name" defaultValue={shop.name} required /></div><div><label>GST rate (%)</label><input name="gst_rate" type="number" min="0" max="100" step="0.01" defaultValue={shop.gst_rate} /></div></div>
        <label><input style={{ width: "auto" }} type="checkbox" name="gst_enabled" defaultChecked={shop.gst_enabled} /> Enable GST on bills and online orders</label>
        <label><input style={{ width: "auto" }} type="checkbox" name="online_enabled" defaultChecked={shop.online_enabled} /> Enable online store</label>
        <button className="btn" style={{ marginTop: 10 }}>Save settings</button></form></div>
      {role === "owner" && <div className="card"><h2>{editingCouponId ? "Edit coupon" : "Create coupon"}</h2>
        <p className="muted">Create a percentage or fixed-amount discount. Usage limits count successfully placed online order requests.</p>
        <form onSubmit={(event) => void saveCoupon(event)}>
          <div className="row">
            <div><label>Coupon code</label><input required minLength={3} maxLength={30} pattern="[A-Za-z0-9_-]+" value={couponDraft.code} onChange={(event) => setCouponDraft({ ...couponDraft, code: event.target.value.toUpperCase() })} placeholder="e.g. GAME10" /></div>
            <div><label>Discount type</label><select value={couponDraft.discount_type} onChange={(event) => setCouponDraft({ ...couponDraft, discount_type: event.target.value as "percent" | "fixed" })}><option value="percent">Percentage (%)</option><option value="fixed">Fixed amount (₹)</option></select></div>
            <div><label>Discount value {couponDraft.discount_type === "percent" ? "(%)" : "(₹)"}</label><input required type="number" min="0.01" max={couponDraft.discount_type === "percent" ? 100 : undefined} step="0.01" value={couponDraft.discount_value} onChange={(event) => setCouponDraft({ ...couponDraft, discount_value: event.target.value })} /></div>
            <div><label>Minimum cart subtotal (₹)</label><input required type="number" min="0" step="0.01" value={couponDraft.minimum_subtotal} onChange={(event) => setCouponDraft({ ...couponDraft, minimum_subtotal: event.target.value })} /></div>
            <div><label>Maximum discount (₹, optional)</label><input type="number" min="0.01" step="0.01" value={couponDraft.maximum_discount} onChange={(event) => setCouponDraft({ ...couponDraft, maximum_discount: event.target.value })} /></div>
            <div><label>Expires (optional)</label><input type="datetime-local" value={couponDraft.expires_at} onChange={(event) => setCouponDraft({ ...couponDraft, expires_at: event.target.value })} /></div>
            <div><label>Usage limit (optional)</label><input type="number" min="1" step="1" value={couponDraft.usage_limit} onChange={(event) => setCouponDraft({ ...couponDraft, usage_limit: event.target.value })} /></div>
          </div>
          <div className="actions"><button className="btn" disabled={busy}>{editingCouponId ? "Save coupon" : "Create coupon"}</button>{editingCouponId && <button type="button" className="btn alt" onClick={() => { setEditingCouponId(null); setCouponDraft({ code: "", discount_type: "percent", discount_value: "10", minimum_subtotal: "0", maximum_discount: "", expires_at: "", usage_limit: "" }); }}>Cancel</button>}</div>
        </form>
        {couponError && <p className="error notice">{couponError} Run migrations 011 and 012 before managing coupons.</p>}
        {!couponError && table(["Code", "Discount", "Minimum", "Uses", "Expires", "Status", "Actions"], coupons.map((coupon) => {
          const expiry = coupon.expires_at ? new Date(coupon.expires_at) : null;
          const expiryText = expiry && !Number.isNaN(expiry.getTime()) ? expiry.toLocaleString() : "Never";
          return [
            <b>{coupon.code}</b>,
            coupon.discount_type === "percent" ? `${coupon.discount_value}%` : money(Number(coupon.discount_value)),
            money(Number(coupon.minimum_subtotal)),
            `${coupon.used_count}${coupon.usage_limit ? ` / ${coupon.usage_limit}` : ""}`,
            expiryText,
            coupon.active ? "Active" : "Disabled",
            <div className="actions">
              <button type="button" className="btn alt small" onClick={() => {
                setEditingCouponId(coupon.id);
                setCouponDraft({
                  code: coupon.code, discount_type: coupon.discount_type, discount_value: String(coupon.discount_value),
                  minimum_subtotal: String(coupon.minimum_subtotal), maximum_discount: coupon.maximum_discount === null ? "" : String(coupon.maximum_discount),
                  expires_at: coupon.expires_at ? new Date(Date.parse(coupon.expires_at) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "",
                  usage_limit: coupon.usage_limit === null ? "" : String(coupon.usage_limit),
                });
              }}>Edit</button>
              <button type="button" className="btn alt small" onClick={() => void toggleCoupon(coupon)}>{coupon.active ? "Disable" : "Enable"}</button>
            </div>,
          ];
        }))}
      </div>}
      <div className="card"><h2>Public marketplace</h2><p>The website homepage is your catalog and order page:</p><a href="/" target="_blank" rel="noreferrer">{typeof window !== "undefined" ? window.location.origin : ""}/</a><p className="muted">Orders start as pending requests. Stock is deducted only when the owner confirms the order. No payment gateway is enabled.</p></div>
      <div className="card"><h2>Team · {role === "owner" ? "Owner" : "Counter staff"}</h2>{role === "owner" ? <><form onSubmit={(event) => { event.preventDefault(); void action(async () => { const { error: inviteError } = await getSupabase().rpc("invite_staff", { p_shop_id: activeShop.id, p_email: inviteEmail }); if (inviteError) throw inviteError; setInviteEmail(""); }, "Staff invitation saved. Ask them to create an account with this email."); }}><div className="row"><div><label>Invite staff email</label><input type="email" required value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} /></div><button className="btn">Invite staff</button></div></form>{table(["User ID", "Role"], members.map((m) => [m.user_id, m.role]))}</> : <p className="muted">Only the shop owner can invite staff or change shop settings.</p>}</div>
      <div className="card"><h2>Theme &amp; backup</h2><div className="actions"><button className="btn alt" onClick={() => { const next = theme === "dark" ? "light" : "dark"; setTheme(next); document.documentElement.dataset.theme = next; localStorage.setItem("sportshub-theme", next); }}>Switch to {theme === "dark" ? "light" : "dark"} theme</button><button className="btn" disabled={busy} onClick={() => void backup()}>Download backup</button></div>
        <p className="muted">Backups include products, variants, sales, supplier data, expenses, stock movements and reviews. Store the file privately. Restore replaces this shop&apos;s current records.</p>
        <label>Restore JSON backup</label><input type="file" accept=".json,application/json" disabled={busy} onChange={(e) => { void restoreBackup(e.target.files?.[0]); e.currentTarget.value = ""; }} />
      </div></>;
  }

  return <>
    <header><div><h1>🏅 {shop.name}</h1><small>Inventory &amp; Accounts · {role}</small></div><span className="muted">{user.email}</span><div className="actions">{role === "owner" && <button className="btn alt small" onClick={() => setTab("reviews")}>Reviews <span className="tag">{reviews.filter((review) => review.status === "pending").length}</span></button>}<a className="btn alt small" href="/">Marketplace</a><button className="btn alt small" onClick={() => void action(sync)}>Refresh</button><button className="btn alt small" onClick={() => void logout()}>Sign out</button></div></header>
    <nav>{navItems.filter(([key]) => role === "owner" || ["dash", "inbox", "inv", "orders", "sell", "sales", "customers"].includes(key)).map(([key, title]) => <button key={key} className={tab === key ? "active" : ""} onClick={() => { setTab(key); setError(""); setNotice(""); }}>{title}{key === "inbox" && adminNotifications.filter((notification) => !notification.read_at).length > 0 && <span className="tag low">{adminNotifications.filter((notification) => !notification.read_at).length}</span>}{key === "orders" && onlineOrders.filter((order) => order.fulfillment_status === "pending").length > 0 && <span className="tag low">{onlineOrders.filter((order) => order.fulfillment_status === "pending").length}</span>}</button>)}</nav>
    <main>{error && <div className="error notice">{error}</div>}{notice && <div className="success notice">{notice}</div>}{content}</main>
  </>;
}
