export type HomeSection = "sports" | "nutrition";
export type HomeFacetType = "brand" | "category";
export type HomeSettings = {
  hero: { eyebrow: string; title: string; description: string; images: string[] };
  facetOrder: Record<HomeFacetType, Record<HomeSection, string[]>>;
};
export const DEFAULT_HOME_SETTINGS: HomeSettings = {
  hero: {
    eyebrow: "Premium sports gear · Online store",
    title: "GEAR UP.\nGAME ON.",
    description: "Cricket, football, badminton, gym equipment aur sportswear — apna game upgrade karne ke liye sab ek jagah.",
    images: [],
  },
  facetOrder: {
    brand: { sports: [], nutrition: [] },
    category: { sports: [], nutrition: [] },
  },
};

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function stringValue(value: unknown, fallback: string, maxLength: number) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : fallback;
}

function facetOrderValue(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((item): item is string => typeof item === "string" && item.length <= 120))].slice(0, 100)
    : [];
}

export function normalizeHomeSettings(value: unknown): HomeSettings {
  const settings = objectValue(value);
  const hero = objectValue(settings.hero);
  const facetOrder = objectValue(settings.facetOrder);
  const brands = objectValue(facetOrder.brand);
  const categories = objectValue(facetOrder.category);
  const images = Array.isArray(hero.images)
    ? hero.images.filter((image): image is string => typeof image === "string" && image.startsWith("https://res.cloudinary.com/")).slice(0, 8)
    : [];
  return {
    hero: {
      eyebrow: stringValue(hero.eyebrow, DEFAULT_HOME_SETTINGS.hero.eyebrow, 100) || DEFAULT_HOME_SETTINGS.hero.eyebrow,
      title: stringValue(hero.title, DEFAULT_HOME_SETTINGS.hero.title, 120) || DEFAULT_HOME_SETTINGS.hero.title,
      description: stringValue(hero.description, DEFAULT_HOME_SETTINGS.hero.description, 400) || DEFAULT_HOME_SETTINGS.hero.description,
      images,
    },
    facetOrder: {
      brand: { sports: facetOrderValue(brands.sports), nutrition: facetOrderValue(brands.nutrition) },
      category: { sports: facetOrderValue(categories.sports), nutrition: facetOrderValue(categories.nutrition) },
    },
  };
}

export type Store = {
  id: string;
  name: string;
  slug: string;
  gst_enabled: boolean;
  gst_rate: number;
  online_enabled: boolean;
  home_settings?: HomeSettings | Record<string, unknown> | null;
};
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
  mrp?: number | null;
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
  sku?: string | null;
  purchase_price?: number;
  low_stock_at?: number;
  created_at?: string;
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
