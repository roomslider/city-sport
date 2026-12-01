import { randomUUID } from "node:crypto";
import { revalidateTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { isCloudinaryImageUrl } from "@/lib/product-image";

export const runtime = "nodejs";

function failure(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

function getOwnerContext(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!tokenMatch) return { error: failure("Sign in as the shop owner.", 401) };
  if (!supabaseUrl || !supabaseKey) return { error: failure("Supabase is not configured.", 500) };
  const client = createClient(supabaseUrl, supabaseKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: authorization } },
  });
  return { authorization, tokenMatch, client };
}

export async function PATCH(request: Request) {
  const context = getOwnerContext(request);
  if ("error" in context) return context.error;
  const { data: { user }, error: authError } = await context.client.auth.getUser(context.tokenMatch[1]);
  if (authError || !user) return failure("Your session has expired. Sign in again.", 401);

  let body: {
    id?: string;
    shopId?: string;
    name?: string;
    brand?: string;
    description?: string;
    selling_price?: number;
    mrp?: number | null;
    purchase_price?: number;
    stock?: number;
    low_stock_at?: number;
    active?: boolean;
    featured?: boolean;
    sort_order?: number;
    section?: "sports" | "nutrition";
    category?: string;
    variant?: string;
    size?: string;
    color?: string;
    sku?: string | null;
    image_path?: string | null;
    image_gallery?: string[];
  };
  try {
    const payload: unknown = await request.json();
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return failure("Product changes are invalid.", 400);
    body = payload as typeof body;
  } catch { return failure("Product changes are invalid.", 400); }
  if (!body.id || !body.shopId) return failure("Product id and shop id are required.", 400);
  const { data: membership, error: membershipError } = await context.client
    .from("memberships").select("role").eq("shop_id", body.shopId).eq("user_id", user.id).eq("role", "owner").maybeSingle();
  if (membershipError || !membership) return failure("Only the shop owner can edit products.", 403);

  const { data: variant, error: variantError } = await context.client.from("product_variants")
    .select("id,product_id,shop_id,selling_price,mrp").eq("id", body.id).eq("shop_id", body.shopId).maybeSingle();
  if (variantError || !variant) return failure("Product variant was not found.", 404);
  const productUpdate: Record<string, unknown> = {};
  const variantUpdate: Record<string, unknown> = {};
  const sellingPrice = typeof body.selling_price === "number" ? body.selling_price : Number(variant.selling_price);
  const mrp = Object.hasOwn(body, "mrp") ? body.mrp : variant.mrp;
  if (body.name !== undefined && (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 120)) {
    return failure("Product name must contain 1 to 120 characters.", 400);
  }
  if (body.brand !== undefined && (typeof body.brand !== "string" || body.brand.trim().length > 80)) {
    return failure("Brand must be 80 characters or fewer.", 400);
  }
  if (body.description !== undefined && (typeof body.description !== "string" || body.description.length > 2000)) {
    return failure("Description must be 2,000 characters or fewer.", 400);
  }
  if (body.category !== undefined && (typeof body.category !== "string" || !body.category.trim() || body.category.trim().length > 80)) {
    return failure("Category must contain 1 to 80 characters.", 400);
  }
  if (body.section !== undefined && body.section !== "sports" && body.section !== "nutrition") {
    return failure("Choose a valid product section.", 400);
  }
  if (body.active !== undefined && typeof body.active !== "boolean") return failure("Active state is invalid.", 400);
  if (body.featured !== undefined && typeof body.featured !== "boolean") return failure("Featured state is invalid.", 400);
  if (body.sort_order !== undefined && (!Number.isSafeInteger(body.sort_order) || body.sort_order < 0)) {
    return failure("Sort position must be a non-negative whole number.", 400);
  }
  for (const [label, value, max] of [
    ["Variant", body.variant, 80],
    ["Size", body.size, 40],
    ["Colour", body.color, 40],
  ] as const) {
    if (value !== undefined && (typeof value !== "string" || value.trim().length > max)) {
      return failure(`${label} must be ${max} characters or fewer.`, 400);
    }
  }
  if (body.sku !== undefined && body.sku !== null && (typeof body.sku !== "string" || body.sku.trim().length > 80)) {
    return failure("SKU must be 80 characters or fewer.", 400);
  }
  if (body.purchase_price !== undefined && (typeof body.purchase_price !== "number" || !Number.isFinite(body.purchase_price) || body.purchase_price < 0)) {
    return failure("Purchase cost must be a non-negative number.", 400);
  }
  if (body.low_stock_at !== undefined && (!Number.isSafeInteger(body.low_stock_at) || body.low_stock_at < 0)) {
    return failure("Low-stock threshold must be a non-negative whole number.", 400);
  }
  if (body.selling_price !== undefined && (typeof body.selling_price !== "number" || !Number.isFinite(body.selling_price) || body.selling_price < 0)) {
    return failure("Selling price must be a non-negative number.", 400);
  }
  if (body.stock !== undefined && (!Number.isSafeInteger(body.stock) || body.stock < 0)) {
    return failure("Stock must be a non-negative whole number.", 400);
  }
  if (mrp !== null && (typeof mrp !== "number" || !Number.isFinite(mrp) || mrp < sellingPrice)) {
    return failure("MRP must be equal to or greater than the selling price.", 400);
  }
  if (typeof body.name === "string") productUpdate.name = body.name.trim();
  if (typeof body.brand === "string") productUpdate.brand = body.brand.trim();
  if (typeof body.description === "string") productUpdate.description = body.description.trim();
  if (body.section === "sports" || body.section === "nutrition") productUpdate.section = body.section;
  if (typeof body.category === "string") productUpdate.category = body.category.trim();
  if (typeof body.featured === "boolean") productUpdate.featured = body.featured;
  if (typeof body.sort_order === "number") productUpdate.sort_order = body.sort_order;
  if (typeof body.active === "boolean") {
    productUpdate.active = body.active;
    variantUpdate.active = body.active;
  }
  if (typeof body.variant === "string") variantUpdate.variant = body.variant.trim();
  if (typeof body.size === "string") variantUpdate.size = body.size.trim();
  if (typeof body.color === "string") variantUpdate.color = body.color.trim();
  if (typeof body.sku === "string" || body.sku === null) variantUpdate.sku = body.sku?.trim() || null;
  if (typeof body.purchase_price === "number") variantUpdate.purchase_price = body.purchase_price;
  if (typeof body.low_stock_at === "number") variantUpdate.low_stock_at = body.low_stock_at;
  if (typeof body.selling_price === "number") variantUpdate.selling_price = body.selling_price;
  if (Object.hasOwn(body, "mrp")) variantUpdate.mrp = body.mrp;
  if (typeof body.stock === "number") variantUpdate.stock = body.stock;
  if (Object.hasOwn(body, "image_gallery")) {
    if (!Array.isArray(body.image_gallery) || body.image_gallery.length > 8
      || !body.image_gallery.every((image) => typeof image === "string" && isCloudinaryImageUrl(image))) {
      return failure("Product gallery must contain up to 8 valid Cloudinary URLs.", 400);
    }
    variantUpdate.image_gallery = body.image_gallery;
    variantUpdate.image_path = body.image_gallery[0] || null;
  } else if (typeof body.image_path === "string" || body.image_path === null) {
    if (typeof body.image_path === "string" && !isCloudinaryImageUrl(body.image_path)) {
      return failure("Product image must be a valid Cloudinary URL.", 400);
    }
    variantUpdate.image_path = body.image_path;
  }
  if (!Object.keys(productUpdate).length && !Object.keys(variantUpdate).length) {
    return failure("No valid product changes supplied.", 400);
  }
  if (Object.keys(productUpdate).length) {
    const { error } = await context.client.from("products").update(productUpdate)
      .eq("id", variant.product_id).eq("shop_id", body.shopId);
    if (error) return failure(error.message, 500);
  }
  if (Object.keys(variantUpdate).length) {
    const { error } = await context.client.from("product_variants").update(variantUpdate)
      .eq("id", variant.id).eq("shop_id", body.shopId);
    if (error) return failure(error.message, 500);
  }
  revalidateTag("public-catalog");
  return NextResponse.json({ updated: true, productId: variant.product_id, variantId: variant.id });
}

export async function POST(request: Request) {
  const context = getOwnerContext(request);
  if ("error" in context) return context.error;
  const { data: { user }, error: authError } = await context.client.auth.getUser(context.tokenMatch[1]);
  if (authError || !user) return failure("Your session has expired. Sign in again.", 401);

  const body = await request.json() as {
    shopId?: string;
    name?: string;
    brand?: string;
    category?: string;
    section?: "sports" | "nutrition";
    selling_price?: number;
    mrp?: number | null;
    stock?: number;
  };
  if (!body.shopId || !body.name?.trim() || !body.category?.trim()) {
    return failure("Shop, product name and category are required.", 400);
  }
  if (body.section !== "sports" && body.section !== "nutrition") {
    return failure("Choose a valid product section.", 400);
  }
  if (typeof body.selling_price !== "number" || !Number.isFinite(body.selling_price) || body.selling_price < 0) {
    return failure("Enter a valid product price.", 400);
  }
  if (body.mrp !== undefined && body.mrp !== null
    && (!Number.isFinite(body.mrp) || body.mrp < body.selling_price)) {
    return failure("MRP must be equal to or greater than the selling price.", 400);
  }
  if (typeof body.stock !== "number" || !Number.isSafeInteger(body.stock) || body.stock < 0) {
    return failure("Enter a valid stock quantity.", 400);
  }

  const { data: membership, error: membershipError } = await context.client
    .from("memberships").select("role").eq("shop_id", body.shopId).eq("user_id", user.id).eq("role", "owner").maybeSingle();
  if (membershipError || !membership) return failure("Only the shop owner can add products.", 403);

  const productId = randomUUID();
  const variantId = randomUUID();
  const { error } = await context.client.rpc("save_product_variant", {
    p_shop_id: body.shopId,
    p_product_id: productId,
    p_variant_id: variantId,
    p_product: {
      name: body.name.trim(), description: "", brand: body.brand?.trim() || "",
      category: body.category.trim(), section: body.section, active: true,
    },
    p_variant: { size: "", color: "", selling_price: body.selling_price, mrp: body.mrp ?? null, stock: body.stock, low_stock_at: 5, active: true },
  });
  if (error) return failure(error.message, 500);
  revalidateTag("public-catalog");
  return NextResponse.json({ product: {
    id: variantId, product_id: productId, name: body.name.trim(), description: "", brand: body.brand?.trim() || "",
    category: body.category.trim(), section: body.section, variant: "", size: "", color: "",
    selling_price: body.selling_price, mrp: body.mrp ?? null, stock: body.stock, image_path: null, image_gallery: [],
    featured: false, sort_order: 0, active: true,
  } }, { status: 201 });
}

export async function DELETE(request: Request) {
  const context = getOwnerContext(request);
  if ("error" in context) return context.error;
  const { data: { user }, error: authError } = await context.client.auth.getUser(context.tokenMatch[1]);
  if (authError || !user) return failure("Your session has expired. Sign in again.", 401);
  let body: { id?: string; shopId?: string };
  try { body = await request.json(); } catch { return failure("Product request is invalid.", 400); }
  if (!body.id || !body.shopId) return failure("Product id and shop id are required.", 400);
  const { data: membership, error: membershipError } = await context.client
    .from("memberships").select("role").eq("shop_id", body.shopId).eq("user_id", user.id).eq("role", "owner").maybeSingle();
  if (membershipError || !membership) return failure("Only the shop owner can delete products.", 403);
  const { data: variant, error: variantError } = await context.client.from("product_variants")
    .select("product_id").eq("id", body.id).eq("shop_id", body.shopId).maybeSingle();
  if (variantError || !variant) return failure("Product variant was not found.", 404);
  const { error: productError } = await context.client.from("products").update({ active: false })
    .eq("id", variant.product_id).eq("shop_id", body.shopId);
  if (productError) return failure(productError.message, 500);
  const { error } = await context.client.from("product_variants").update({ active: false })
    .eq("product_id", variant.product_id).eq("shop_id", body.shopId);
  if (error) return failure(error.message, 500);
  revalidateTag("public-catalog");
  return NextResponse.json({ archived: true });
}
