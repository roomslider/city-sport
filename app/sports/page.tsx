import Marketplace from "@/components/Marketplace";
import type { Metadata } from "next";
import { getPublicCatalogSnapshot } from "@/lib/server-catalog";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sports Equipment & Gear in Indore",
  description: "Browse sports equipment, cricket, football, fitness gear and more from City Sports in Indore.",
  alternates: { canonical: "/sports" },
};

export default async function SportsPage() {
  const catalog = await getPublicCatalogSnapshot();
  return <Marketplace section="sports" initialStore={catalog.store} initialProducts={catalog.products} />;
}
