import { supabase } from "@/lib/supabase";

export type Store = { id: string; name: string; slug: string; gst_enabled: boolean; gst_rate: number; online_enabled: boolean };
export type Product = {
  id: string;
  name: string;
  description: string;
  brand: string;
  category: string;
  section: "sports" | "nutrition";
  variant: string;
  size: string;
  color: string;
  selling_price: number;
  stock: number;
  image_path: string | null;
  image_gallery: string[];
  featured: boolean;
  sort_order: number;
  active: boolean;
};
type MarketplaceCatalog = { store: Store; products: Product[] };

let cachedCatalog: { value: MarketplaceCatalog; expiresAt: number } | null = null;
let pendingCatalog: Promise<MarketplaceCatalog> | null = null;
let catalogRequestId = 0;
const CATALOG_CACHE_MS = 30_000;

export const money = (value: number) => "₹" + Math.round(Number(value) || 0).toLocaleString("en-IN");

export const productLabel = (product: Pick<Product, "name" | "variant" | "size" | "color">) => {
  const options = [product.variant, product.size, product.color].filter(Boolean).join(" / ");
  return options ? `${product.name} · ${options}` : product.name;
};

export async function loadMarketplaceCatalog({ refresh = false }: { refresh?: boolean } = {}): Promise<MarketplaceCatalog> {
  if (!supabase) throw new Error("Marketplace configuration is missing.");

  if (!refresh && cachedCatalog && cachedCatalog.expiresAt > Date.now()) return cachedCatalog.value;
  if (!refresh && pendingCatalog) return pendingCatalog;

  const requestId = ++catalogRequestId;
  const request = (async (): Promise<MarketplaceCatalog> => {
    const { data: shop, error: shopError } = await supabase
      .from("shops")
      .select("id,name,slug,gst_enabled,gst_rate,online_enabled")
      .eq("online_enabled", true)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (shopError) throw new Error(shopError.message);
    if (!shop) throw new Error("The marketplace is not available.");

    const { data: catalog, error: catalogError } = await supabase
      .rpc("get_public_catalog_with_images", { p_slug: shop.slug });
    if (catalogError) throw new Error(catalogError.message);

    const result = { store: shop as Store, products: (catalog || []) as Product[] };
    if (requestId === catalogRequestId) cachedCatalog = { value: result, expiresAt: Date.now() + CATALOG_CACHE_MS };
    return result;
  })();

  pendingCatalog = request;
  try {
    return await request;
  } finally {
    if (pendingCatalog === request) pendingCatalog = null;
  }
}
