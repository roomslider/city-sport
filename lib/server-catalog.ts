import { unstable_cache } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import type { Product, Store } from "@/lib/marketplace";

const readCatalog = unstable_cache(async () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase configuration is missing.");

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
  return { store: shop as Store, products: (data || []) as Product[] };
}, ["public-catalog-facets"], { revalidate: 60, tags: ["public-catalog"] });

export function getPublicCatalogSnapshot() {
  return readCatalog();
}

export function getPublicCatalogProducts() {
  return readCatalog().then((catalog) => catalog.products);
}
