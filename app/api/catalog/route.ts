import { unstable_cache } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const publicCache = "public, max-age=0, s-maxage=60, stale-while-revalidate=300";
type CatalogRow = {
  id: string;
  product_id: string;
  name: string;
  description: string;
  brand: string;
  category: string;
  section: "sports" | "nutrition";
  variant: string;
  size: string;
  color: string;
  selling_price: number;
  mrp: number | null;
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
  created_at?: string;
};

function failure(message: string, status = 500) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

async function readCatalog() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Marketplace configuration is missing.");
  const client = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const { data: shop, error: shopError } = await client.from("shops")
    .select("id,name,slug,gst_enabled,gst_rate,online_enabled")
    .eq("online_enabled", true).order("created_at", { ascending: true }).limit(1).maybeSingle();
  if (shopError) throw new Error(shopError.message);
  if (!shop) throw new Error("The marketplace is not available.");
  const { data, error } = await client.rpc("get_public_catalog_with_variants", { p_slug: shop.slug });
  if (error) throw new Error(error.message);
  return { shop, rows: (data || []) as CatalogRow[] };
}

const readCachedCatalog = unstable_cache(readCatalog, ["public-product-catalog"], {
  revalidate: 60,
  tags: ["public-catalog"],
});

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const refresh = params.get("refresh") === "1";
  const view = params.get("view");
  if (view !== "cards" && view !== "full") return failure("Catalog view is invalid.", 400);
  let catalog: Awaited<ReturnType<typeof readCatalog>>;
  try {
    catalog = refresh ? await readCatalog() : await readCachedCatalog();
  } catch (error) {
    return failure(error instanceof Error ? error.message : "The marketplace could not be loaded.");
  }
  const rows = catalog.rows;
  const products = view === "cards" ? rows.map((product) => ({
    id: product.id,
    product_id: product.product_id,
    name: product.name,
    description: product.description.trim().slice(0, 180),
    brand: product.brand,
    category: product.category,
    section: product.section,
    variant: "",
    size: product.size,
    color: product.color,
    selling_price: product.selling_price,
    mrp: product.mrp,
    stock: product.stock,
    image_path: product.image_path,
    image_gallery: product.image_gallery,
    product_image_path: product.product_image_path,
    product_image_gallery: product.product_image_gallery,
    featured: product.featured,
    sort_order: product.sort_order,
    active: product.active,
    rating_average: product.rating_average,
    rating_count: product.rating_count,
    created_at: product.created_at,
  })) : rows;
  return NextResponse.json({ store: catalog.shop, products }, {
    headers: { "Cache-Control": refresh ? "private, no-store" : publicCache },
  });
}
