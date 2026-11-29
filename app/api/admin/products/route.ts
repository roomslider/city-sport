import { randomUUID } from "node:crypto";
import { revalidateTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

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
    selling_price?: number;
    stock?: number;
    active?: boolean;
    section?: "sports" | "nutrition";
    category?: string;
    image_path?: string;
    image_gallery?: string[];
  };
  try { body = await request.json(); } catch { return failure("Product changes are invalid.", 400); }
  if (!body.id || !body.shopId) return failure("Product id and shop id are required.", 400);
  const { data: membership, error: membershipError } = await context.client
    .from("memberships").select("role").eq("shop_id", body.shopId).eq("user_id", user.id).eq("role", "owner").maybeSingle();
  if (membershipError || !membership) return failure("Only the shop owner can edit products.", 403);

  const { data: variant, error: variantError } = await context.client.from("product_variants")
    .select("id,product_id,shop_id").eq("id", body.id).eq("shop_id", body.shopId).maybeSingle();
  if (variantError || !variant) return failure("Product variant was not found.", 404);
  const productUpdate: Record<string, unknown> = {};
  const variantUpdate: Record<string, unknown> = {};
  if (typeof body.name === "string" && body.name.trim()) productUpdate.name = body.name.trim();
  if (body.section === "sports" || body.section === "nutrition") productUpdate.section = body.section;
  if (typeof body.category === "string") productUpdate.category = body.category.trim();
  if (typeof body.active === "boolean") {
    productUpdate.active = body.active;
    variantUpdate.active = body.active;
  }
  if (typeof body.selling_price === "number" && Number.isFinite(body.selling_price) && body.selling_price >= 0) {
    variantUpdate.selling_price = body.selling_price;
  }
  if (typeof body.stock === "number" && Number.isSafeInteger(body.stock) && body.stock >= 0) variantUpdate.stock = body.stock;
  if (typeof body.image_path === "string" || body.image_path === null) variantUpdate.image_path = body.image_path;
  if (Array.isArray(body.image_gallery)
    && body.image_gallery.every((image) => typeof image === "string" && image.startsWith("https://res.cloudinary.com/"))) {
    variantUpdate.image_gallery = body.image_gallery;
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
    p_variant: { size: "", color: "", selling_price: body.selling_price, stock: body.stock, low_stock_at: 5, active: true },
  });
  if (error) return failure(error.message, 500);
  revalidateTag("public-catalog");
  return NextResponse.json({ product: {
    id: variantId, product_id: productId, name: body.name.trim(), description: "", brand: body.brand?.trim() || "",
    category: body.category.trim(), section: body.section, variant: "", size: "", color: "",
    selling_price: body.selling_price, stock: body.stock, image_path: null, image_gallery: [],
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
