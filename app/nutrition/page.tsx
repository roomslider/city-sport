import Marketplace from "@/components/Marketplace";
import type { Metadata } from "next";
import { getPublicCatalogSnapshot } from "@/lib/server-catalog";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sports Nutrition & Supplements in Indore",
  description: "Browse protein, creatine, vitamins and other sports nutrition products from City Sports in Indore.",
  alternates: { canonical: "/nutrition" },
};

export default async function NutritionPage() {
  const catalog = await getPublicCatalogSnapshot();
  return <Marketplace section="nutrition" initialStore={catalog.store} initialProducts={catalog.products} />;
}
