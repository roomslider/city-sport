import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Marketplace from "@/components/Marketplace";
import { findCatalogFacet } from "@/lib/catalog-facets";
import { getPublicCatalogProducts, getPublicCatalogSnapshot } from "@/lib/server-catalog";

type CategoryPageProps = { params: Promise<{ category: string }> };
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: CategoryPageProps): Promise<Metadata> {
  const { category: slug } = await params;
  const products = await getPublicCatalogProducts();
  const category = findCatalogFacet(products, "category", slug);
  if (!category) return { title: "Category not found | City Sports", robots: { index: false, follow: false } };

  const description = `Browse ${category.label} products at City Sports in Indore. Compare available brands, sizes, colours and prices.`;
  const canonical = `/category/${encodeURIComponent(category.slug)}`;
  return {
    title: `${category.label} in Indore | City Sports`,
    description,
    alternates: { canonical },
    openGraph: { title: `${category.label} | City Sports`, description, url: canonical, type: "website", siteName: "City Sports" },
  };
}

export default async function CategoryPage({ params }: CategoryPageProps) {
  const { category: slug } = await params;
  const catalog = await getPublicCatalogSnapshot();
  const category = findCatalogFacet(catalog.products, "category", slug);
  if (!category) notFound();
  return <Marketplace section={null} initialCategory={category.label} initialStore={catalog.store} initialProducts={catalog.products} />;
}
