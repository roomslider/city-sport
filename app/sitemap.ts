import type { MetadataRoute } from "next";
import { catalogFacetLabels } from "@/lib/catalog-facets";
import { getPublicCatalogProducts } from "@/lib/server-catalog";
import { productRouteSlug } from "@/lib/product-slug";

export const dynamic = "force-dynamic";

const siteUrl = "https://citysports.vercel.app";
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pages: MetadataRoute.Sitemap = [
    { url: siteUrl, changeFrequency: "daily", priority: 1 },
    { url: `${siteUrl}/sports`, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/nutrition`, changeFrequency: "daily", priority: 0.9 },
    { url: `${siteUrl}/company`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${siteUrl}/terms`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${siteUrl}/privacy`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${siteUrl}/legal`, changeFrequency: "yearly", priority: 0.3 },
  ];
  try {
    const data = await getPublicCatalogProducts();
    const productsByFamily = new Map(data.filter((row) => row.active).map((row) => [row.product_id || row.id, row]));
    const products = [...productsByFamily.values()];
    const productUrls = new Set(products.map((product) =>
      `${siteUrl}/product/${encodeURIComponent(productRouteSlug(product, products))}`));
    const brandUrls = catalogFacetLabels(data, "brand").map((brand) => `${siteUrl}/brand/${encodeURIComponent(brand.slug)}`);
    const categoryUrls = catalogFacetLabels(data, "category").map((category) => `${siteUrl}/category/${encodeURIComponent(category.slug)}`);
    const browseUrls = [...new Set([...brandUrls, ...categoryUrls])];
    return [...pages, ...browseUrls.map((url) => ({
      url,
      changeFrequency: "weekly" as const,
      priority: 0.6,
    })), ...[...productUrls].map((productUrl) => ({
      url: productUrl,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    }))];
  } catch (error) {
    console.error("Could not add product pages to sitemap.", error);
    return pages;
  }
}
