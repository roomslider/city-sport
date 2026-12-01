import { revalidateTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function PATCH(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!tokenMatch) return NextResponse.json({ error: "Sign in as the shop owner." }, { status: 401 });
  if (!supabaseUrl || !supabaseKey) return NextResponse.json({ error: "Supabase is not configured." }, { status: 500 });
  const client = createClient(supabaseUrl, supabaseKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: authorization } },
  });
  const { data: { user }, error: authError } = await client.auth.getUser(tokenMatch[1]);
  if (authError || !user) return NextResponse.json({ error: "Your session has expired." }, { status: 401 });
  let body: { shopId?: string; section?: "sports" | "nutrition"; category?: string; brand?: string; startOrder?: number; ids?: string[] };
  try {
    const payload: unknown = await request.json();
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return NextResponse.json({ error: "Product order is invalid." }, { status: 400 });
    }
    body = payload as typeof body;
  } catch {
    return NextResponse.json({ error: "Product order is invalid." }, { status: 400 });
  }
  if (!body.shopId || !body.section || !Array.isArray(body.ids) || body.ids.length > 500
    || body.ids.some((id) => typeof id !== "string") || new Set(body.ids).size !== body.ids.length
    || (body.category !== undefined && typeof body.category !== "string")
    || (body.brand !== undefined && typeof body.brand !== "string")
    || (body.startOrder !== undefined && (!Number.isSafeInteger(body.startOrder) || body.startOrder < 0))) {
    return NextResponse.json({ error: "Shop, section and unique ordered product ids are required." }, { status: 400 });
  }
  const { data: membership, error: membershipError } = await client
    .from("memberships").select("role").eq("shop_id", body.shopId).eq("user_id", user.id).eq("role", "owner").maybeSingle();
  if (membershipError || !membership) return NextResponse.json({ error: "Only the shop owner can reorder products." }, { status: 403 });

  let productsQuery = client.from("products").select("id").eq("shop_id", body.shopId).eq("section", body.section);
  if (body.category !== undefined) productsQuery = productsQuery.eq("category", body.category);
  if (body.brand !== undefined) productsQuery = productsQuery.eq("brand", body.brand);
  const { data: products, error: productsError } = await productsQuery;
  if (productsError) return NextResponse.json({ error: productsError.message }, { status: 500 });
  const allowedIds = new Set((products || []).map((product) => product.id));
  if (body.ids.some((id) => !allowedIds.has(id))) {
    return NextResponse.json({ error: "The ordered products do not match this section and filter." }, { status: 400 });
  }

  for (let index = 0; index < body.ids.length; index += 1) {
    const { error } = await client.from("products").update({ sort_order: (body.startOrder || 0) + index * 10 })
      .eq("id", body.ids[index]).eq("shop_id", body.shopId).eq("section", body.section);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }
  revalidateTag("public-catalog");
  return NextResponse.json({ saved: true });
}
