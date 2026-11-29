export type Store = { id: string; name: string; slug: string; gst_enabled: boolean; gst_rate: number; online_enabled: boolean };
export type Product = {
  id: string;
  product_id?: string;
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
  product_image_path?: string | null;
  product_image_gallery?: string[];
  featured: boolean;
  sort_order: number;
  active: boolean;
  rating_average?: number;
  rating_count?: number;
};
type MarketplaceCatalog = { store: Store; products: Product[] };

const cachedCatalogs = new Map<string, { value: MarketplaceCatalog; expiresAt: number }>();
const pendingCatalogs = new Map<string, Promise<MarketplaceCatalog>>();
let catalogRequestId = 0;
const CATALOG_CACHE_MS = 30_000;

export const money = (value: number) => "₹" + Math.round(Number(value) || 0).toLocaleString("en-IN");

export const productLabel = (product: Pick<Product, "name" | "variant" | "size" | "color">) => {
  const options = [product.variant, product.size, product.color].filter(Boolean).join(" / ");
  return options ? `${product.name} · ${options}` : product.name;
};

export function invalidateMarketplaceCatalog() {
  cachedCatalogs.clear();
  pendingCatalogs.clear();
  catalogRequestId += 1;
}

export async function loadMarketplaceCatalog({
  refresh = false,
  cardsOnly = false,
}: { refresh?: boolean; cardsOnly?: boolean } = {}): Promise<MarketplaceCatalog> {
  const view = cardsOnly ? "cards" : "full";
  const cached = cachedCatalogs.get(view);
  if (!refresh && cached && cached.expiresAt > Date.now()) return cached.value;
  const pending = pendingCatalogs.get(view);
  if (!refresh && pending) return pending;

  const requestId = catalogRequestId;
  const request = (async (): Promise<MarketplaceCatalog> => {
    const response = await fetch(`/api/catalog?view=${view}${refresh ? "&refresh=1" : ""}`, {
      cache: refresh ? "no-store" : "default",
    });
    const payload = await response.json() as { error?: string; store?: Store; products?: Product[] };
    if (!response.ok || !payload.store || !payload.products) {
      throw new Error(payload.error || "The marketplace could not be loaded.");
    }
    const result = { store: payload.store, products: payload.products };
    if (requestId === catalogRequestId) cachedCatalogs.set(view, { value: result, expiresAt: Date.now() + CATALOG_CACHE_MS });
    return result;
  })();

  pendingCatalogs.set(view, request);
  try {
    return await request;
  } finally {
    if (pendingCatalogs.get(view) === request) pendingCatalogs.delete(view);
  }
}
