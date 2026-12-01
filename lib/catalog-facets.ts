import type { Product } from "@/lib/marketplace";

export type CatalogFacet = "brand" | "category";

export function facetKey(value: string) {
  return value
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function facetSlug(value: string) {
  return facetKey(value).replace(/\s+/g, "-");
}

function titleCase(value: string) {
  return value.replace(/\p{L}[\p{L}\p{N}]*/gu, (word) => {
    if (word.length <= 4 && word === word.toUpperCase()) return word;
    const lower = word.toLowerCase();
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  });
}

function labelScore(value: string) {
  const words = value.trim().split(/\s+/);
  const titleCaseWords = words.filter((word) => {
    const letters = word.replace(/[^\p{L}]/gu, "");
    return letters && letters[0] === letters[0].toUpperCase() && letters.slice(1) === letters.slice(1).toLowerCase();
  }).length;
  const shortAcronyms = words.filter((word) => /^[A-Z0-9]{2,4}$/.test(word)).length;
  return titleCaseWords + shortAcronyms * 2;
}

export function catalogFacetLabels(products: Product[], facet: CatalogFacet) {
  const candidates = new Map<string, string[]>();
  for (const product of products) {
    if (!product.active) continue;
    const raw = String(product[facet] || "").normalize("NFKC").trim().replace(/\s+/g, " ");
    const key = facetKey(raw);
    if (!key) continue;
    candidates.set(key, [...(candidates.get(key) || []), raw]);
  }

  return [...candidates.entries()]
    .map(([key, values]) => {
      const selected = [...new Set(values)].sort((a, b) =>
        labelScore(b) - labelScore(a) || a.localeCompare(b),
      )[0];
      return { key, label: titleCase(selected), slug: facetSlug(selected) };
    })
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function findCatalogFacet(products: Product[], facet: CatalogFacet, slug: string) {
  return catalogFacetLabels(products, facet).find((item) => item.slug === slug) || null;
}
