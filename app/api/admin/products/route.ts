import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

const nutritionCategories = new Set([
  "Whey Protein", "Plant Protein", "Creatine", "Pre-Workout", "BCAA/EAA",
  "Mass Gainer", "Vitamins", "Omega-3", "Herbal",
]);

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

  const body = await request.json() as {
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
  if (!body.id || !body.shopId) return failure("Product id and shop id are required.", 400);
  const { data: membership, error: membershipError } = await context.client
    .from("memberships").select("role").eq("shop_id", body.shopId).eq("user_id", user.id).eq("role", "owner").maybeSingle();
  if (membershipError || !membership) return failure("Only the shop owner can edit products.", 403);

  const update: Record<string, unknown> = {};
  if (typeof body.name === "string") update.name = body.name.trim();
  if (typeof body.selling_price === "number" && body.selling_price >= 0) update.selling_price = body.selling_price;
  if (typeof body.stock === "number" && Number.isInteger(body.stock) && body.stock >= 0) update.stock = body.stock;
  if (typeof body.active === "boolean") update.active = body.active;
  if (body.section === "sports" || body.section === "nutrition") {
    update.section = body.section;
    if (body.section === "nutrition" && typeof body.category === "string" && nutritionCategories.has(body.category)) {
      update.category = body.category;
    }
  }
  if (typeof body.category === "string") update.category = body.category.trim();
  if (typeof body.image_path === "string" || body.image_path === null) update.image_path = body.image_path;
  if (Array.isArray(body.image_gallery)) update.image_gallery = body.image_gallery;

  if (!Object.keys(update).length) return failure("No valid product changes supplied.", 400);
  const { data, error } = await context.client
    .from("products").update(update).eq("id", body.id).eq("shop_id", body.shopId).select("*").maybeSingle();
  if (error) return failure(error.message, 500);
  if (!data) return failure("Product was not found.", 404);
  return NextResponse.json({ product: data });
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

  const { data, error } = await context.client.from("products").insert({
    shop_id: body.shopId,
    name: body.name.trim(),
    brand: body.brand?.trim() || "",
    category: body.category.trim(),
    section: body.section,
    description: "",
    variant: "",
    size: "",
    color: "",
    sku: null,
    purchase_price: 0,
    selling_price: body.selling_price,
    stock: body.stock,
    low_stock_at: 5,
    active: true,
    image_path: null,
    image_gallery: [],
    featured: false,
    sort_order: 0,
  }).select("*").single();
  if (error) return failure(error.message, 500);
  return NextResponse.json({ product: data }, { status: 201 });
}

export async function DELETE(request: Request) {
  const context = getOwnerContext(request);
  if ("error" in context) return context.error;
  const { data: { user }, error: authError } = await context.client.auth.getUser(context.tokenMatch[1]);
  if (authError || !user) return failure("Your session has expired. Sign in again.", 401);
  const body = await request.json() as { id?: string; shopId?: string };
  if (!body.id || !body.shopId) return failure("Product id and shop id are required.", 400);
  const { data: membership, error: membershipError } = await context.client
    .from("memberships").select("role").eq("shop_id", body.shopId).eq("user_id", user.id).eq("role", "owner").maybeSingle();
  if (membershipError || !membership) return failure("Only the shop owner can delete products.", 403);
  const { error } = await context.client.from("products").delete().eq("id", body.id).eq("shop_id", body.shopId);
  if (error) return failure(error.message, 500);
  return NextResponse.json({ deleted: true });
}
