import { revalidateTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { normalizeHomeSettings } from "@/lib/marketplace";

export const runtime = "nodejs";

function failure(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function PATCH(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) return failure("Sign in as the shop owner.", 401);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return failure("Supabase is not configured.", 500);

  const client = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: authorization } },
  });
  const { data: { user }, error: authError } = await client.auth.getUser(tokenMatch[1]);
  if (authError || !user) return failure("Your session has expired.", 401);

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return failure("Homepage settings are invalid.", 400);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return failure("Homepage settings are invalid.", 400);
  }
  const body = payload as { shopId?: unknown; settings?: unknown };
  if (typeof body.shopId !== "string" || !body.settings || typeof body.settings !== "object" || Array.isArray(body.settings)) {
    return failure("Shop and homepage settings are required.", 400);
  }
  const settings = body.settings as Record<string, unknown>;
  const hero = settings.hero;
  const order = settings.facetOrder;
  if (!hero || typeof hero !== "object" || Array.isArray(hero)
    || !order || typeof order !== "object" || Array.isArray(order)) {
    return failure("Homepage settings are incomplete.", 400);
  }
  const heroData = hero as Record<string, unknown>;
  if (typeof heroData.eyebrow !== "string" || typeof heroData.title !== "string"
    || typeof heroData.description !== "string" || !Array.isArray(heroData.images)
    || heroData.eyebrow.length > 100 || heroData.title.length > 120 || heroData.description.length > 400
    || heroData.images.length > 8
    || heroData.images.some((image) => typeof image !== "string" || !image.startsWith("https://res.cloudinary.com/"))) {
    return failure("Hero text or images are invalid.", 400);
  }
  const orderData = order as Record<string, unknown>;
  for (const facetType of ["brand", "category"]) {
    const sectionOrders = orderData[facetType];
    if (!sectionOrders || typeof sectionOrders !== "object" || Array.isArray(sectionOrders)) {
      return failure("Facet order is invalid.", 400);
    }
    const sections = sectionOrders as Record<string, unknown>;
    for (const section of ["sports", "nutrition"]) {
      const keys = sections[section];
      if (!Array.isArray(keys) || keys.length > 100
        || keys.some((value) => typeof value !== "string" || value.length > 120)
        || new Set(keys).size !== keys.length) {
        return failure("Facet order is invalid.", 400);
      }
    }
  }

  const { data: membership, error: membershipError } = await client.from("memberships")
    .select("shop_id").eq("shop_id", body.shopId).eq("user_id", user.id).eq("role", "owner").maybeSingle();
  if (membershipError || !membership) return failure("Only the shop owner can edit homepage settings.", 403);
  const normalized = normalizeHomeSettings(settings);
  const { error: saveError } = await client.from("shops")
    .update({ home_settings: normalized }).eq("id", body.shopId);
  if (saveError) return failure(`Homepage settings could not be saved: ${saveError.message}`, 500);

  revalidateTag("public-catalog");
  return NextResponse.json({ settings: normalized });
}
