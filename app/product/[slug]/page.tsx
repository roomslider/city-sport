import type { Metadata } from "next";
import { createClient } from "@supabase/supabase-js";
import ProductDetails from "@/components/ProductDetails";
import { isCloudinaryImageUrl, optimizedProductImageUrl } from "@/lib/product-image";
import { productSlug } from "@/lib/product-slug";

type ProductMetaRow = {
  product_id: string;
  name: string;
  description: string | null;
  brand: string | null;
  image_path: string | null;
  image_gallery: string[] | null;
};

async function loadProductMetadata(slug: string): Promise<ProductMetaRow | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  const client = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const { data: shop, error: shopError } = await client.from("shops")
    .select("slug").eq("online_enabled", true).order("created_at", { ascending: true }).limit(1).maybeSingle();
  if (shopError) throw new Error(shopError.message);
  if (!shop) return null;
  const { data, error } = await client.rpc("get_public_catalog_with_variants", { p_slug: shop.slug });
  if (error) throw new Error(error.message);
  if (!data) return null;
  const rows = data as ProductMetaRow[];
  return rows.find((product) => slug.endsWith(product.product_id) || productSlug(product.name) === slug) || null;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  let product: ProductMetaRow | null;
  try {
    product = await loadProductMetadata(slug);
  } catch (error) {
    console.error("Could not load product metadata.", error);
    product = null;
  }
  if (!product) return { title: "Product | City Sports" };
  const description = product.description?.trim().slice(0, 180)
    || `${product.name}${product.brand ? ` by ${product.brand}` : ""} at City Sports.`;
  const image = (product.image_gallery || []).find(isCloudinaryImageUrl) || product.image_path;
  const openGraphImage = isCloudinaryImageUrl(image) ? optimizedProductImageUrl(image, 1200) : undefined;
  return {
    title: `${product.name} | City Sports`,
    description,
    openGraph: {
      title: `${product.name} | City Sports`,
      description,
      type: "website",
      siteName: "City Sports",
      ...(openGraphImage ? { images: [{ url: openGraphImage, width: 1200, height: 1200, alt: product.name }] } : {}),
    },
    twitter: {
      card: openGraphImage ? "summary_large_image" : "summary",
      title: `${product.name} | City Sports`,
      description,
      ...(openGraphImage ? { images: [openGraphImage] } : {}),
    },
  };
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <ProductDetails slug={slug} />;
}
