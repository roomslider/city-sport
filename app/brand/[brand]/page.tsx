import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Marketplace from "@/components/Marketplace";
import { findCatalogFacet } from "@/lib/catalog-facets";
import { getPublicCatalogProducts, getPublicCatalogSnapshot } from "@/lib/server-catalog";

type BrandPageProps = { params: Promise<{ brand: string }> };
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: BrandPageProps): Promise<Metadata> {
  const { brand: slug } = await params;
  const products = await getPublicCatalogProducts();
  const brand = findCatalogFacet(products, "brand", slug);
  if (!brand) return { title: "Brand not found | City Sports", robots: { index: false, follow: false } };

  const description = `Shop ${brand.label} sports gear and equipment in Indore at City Sports. Browse available products, variants and prices.`;
  const canonical = `/brand/${encodeURIComponent(brand.slug)}`;
  return {
    title: `${brand.label} Sports Gear in Indore`,
    description,
    alternates: { canonical },
    openGraph: { title: `${brand.label} | City Sports`, description, url: canonical, type: "website", siteName: "City Sports" },
  };
}

export default async function BrandPage({ params }: BrandPageProps) {
  const { brand: slug } = await params;
  const catalog = await getPublicCatalogSnapshot();
  const brand = findCatalogFacet(catalog.products, "brand", slug);
  if (!brand) notFound();
  return <Marketplace section={null} initialBrand={brand.label} initialStore={catalog.store} initialProducts={catalog.products} />;
}
