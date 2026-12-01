import Marketplace from "@/components/Marketplace";
import type { Metadata } from "next";
import { getPublicCatalogSnapshot } from "@/lib/server-catalog";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sports Gear & Nutrition in Indore",
  description: "Shop sports gear, fitness equipment and nutrition products from City Sports in Indore. Browse available products and send an order request.",
  alternates: { canonical: "/" },
};

export default async function Home() {
  const catalog = await getPublicCatalogSnapshot();
  return <Marketplace section={null} mode="home" initialStore={catalog.store} initialProducts={catalog.products} />;
}
