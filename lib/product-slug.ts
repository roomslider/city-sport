import type { Product } from "@/lib/marketplace";

type ProductRouteRecord = Pick<Product, "id" | "product_id" | "name">
  & { brand?: string | null; category?: string | null };

function productFamilyId(product: ProductRouteRecord) {
  return product.product_id || product.id;
}

export function productSlug(name: string): string {
  return name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "") || "product";
}

export function productRouteSlug(product: ProductRouteRecord, catalog: readonly ProductRouteRecord[] = []): string {
  const families = new Map<string, ProductRouteRecord>();
  for (const candidate of [...catalog, product]) families.set(productFamilyId(candidate), candidate);

  const groups = new Map<string, ProductRouteRecord[]>();
  for (const candidate of families.values()) {
    const base = productSlug(candidate.name);
    groups.set(base, [...(groups.get(base) || []), candidate]);
  }

  const used = new Set<string>();
  const allBaseSlugs = new Set(groups.keys());
  const routes = new Map<string, string>();
  const suffixes = [
    (candidate: ProductRouteRecord) => candidate.brand || "",
    (candidate: ProductRouteRecord) => candidate.category || "",
    (candidate: ProductRouteRecord) => [candidate.brand, candidate.category].filter(Boolean).join(" "),
  ];

  for (const [base, group] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (group.length === 1) {
      routes.set(productFamilyId(group[0]), base);
      used.add(base);
      continue;
    }

    for (const candidate of [...group].sort((a, b) => productFamilyId(a).localeCompare(productFamilyId(b)))) {
      let route: string | undefined;
      for (const getSuffix of suffixes) {
        const suffix = productSlug(getSuffix(candidate));
        if (!suffix) continue;
        const proposed = `${base}-${suffix}`;
        const sameRouteCount = group.filter((item) => `${base}-${productSlug(getSuffix(item))}` === proposed).length;
        if (sameRouteCount === 1 && !allBaseSlugs.has(proposed) && !used.has(proposed)) {
          route = proposed;
          break;
        }
      }

      route ||= `${base}-${productFamilyId(candidate)}`;
      routes.set(productFamilyId(candidate), route);
      used.add(route);
    }
  }

  return routes.get(productFamilyId(product)) || productSlug(product.name);
}

export function productHref(product: ProductRouteRecord, catalog: readonly ProductRouteRecord[] = []): string {
  return `/product/${encodeURIComponent(productRouteSlug(product, catalog))}`;
}

export function matchesProductSlug(product: ProductRouteRecord, slug: string, catalog: readonly ProductRouteRecord[] = []): boolean {
  return productRouteSlug(product, catalog) === slug || slug.endsWith(`-${productFamilyId(product)}`);
}
