import type { Product } from "@/lib/marketplace";

export function productSlug(name: string): string {
  return name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "") || "product";
}

export function productHref(product: Pick<Product, "id" | "product_id" | "name">): string {
  const id = product.product_id || product.id;
  return `/product/${encodeURIComponent(`${productSlug(product.name)}-${id}`)}`;
}

export function matchesProductSlug(product: Pick<Product, "id" | "product_id" | "name">, slug: string): boolean {
  const id = product.product_id || product.id;
  return slug.endsWith(id) || productSlug(product.name) === slug;
}
