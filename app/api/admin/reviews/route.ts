import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

function failure(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

async function getOwnerContext(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!tokenMatch) return { error: failure("Sign in as the shop owner.", 401) } as const;
  if (!supabaseUrl || !supabaseKey) return { error: failure("Supabase is not configured.", 500) } as const;
  const client = createClient<any>(supabaseUrl, supabaseKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: authorization } },
  });
  const { data: { user }, error } = await client.auth.getUser(tokenMatch[1]);
  if (error || !user) return { error: failure("Your session has expired. Sign in again.", 401) } as const;
  return { client, token: tokenMatch[1], user } as const;
}

async function verifyReviewOwner(
  client: SupabaseClient<any, "public", "public", any, any>,
  userId: string,
  reviewId: string,
) {
  const { data: review, error: reviewError } = await client
    .from("product_reviews").select("product_id").eq("id", reviewId).maybeSingle();
  if (reviewError || !review) return { error: failure("Review was not found.", 404) } as const;
  const { data: product, error: productError } = await client
    .from("products").select("shop_id").eq("id", review.product_id).maybeSingle();
  if (productError || !product) return { error: failure("Product was not found.", 404) } as const;
  const { data: membership, error: membershipError } = await client
    .from("memberships").select("role").eq("shop_id", product.shop_id)
    .eq("user_id", userId).eq("role", "owner").maybeSingle();
  if (membershipError || !membership) return { error: failure("Only the shop owner can moderate reviews.", 403) } as const;
  return { productId: review.product_id } as const;
}

export async function PATCH(request: Request) {
  const context = await getOwnerContext(request);
  if ("error" in context) return context.error;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return failure("Review update is invalid.", 400);
  }
  if (!body || typeof body !== "object") return failure("Review update is invalid.", 400);
  const payload = body as Record<string, unknown>;
  const id = typeof payload.id === "string" ? payload.id : "";
  const status = payload.status;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
    || !["pending", "approved", "hidden"].includes(String(status))) {
    return failure("Review id or moderation status is invalid.", 400);
  }
  const ownership = await verifyReviewOwner(context.client, context.user.id, id);
  if ("error" in ownership) return ownership.error;
  const { error } = await context.client.from("product_reviews").update({ status }).eq("id", id);
  if (error) return failure(error.message, 500);
  revalidateTag("public-catalog");
  return NextResponse.json({ updated: true });
}

export async function DELETE(request: Request) {
  const context = await getOwnerContext(request);
  if ("error" in context) return context.error;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return failure("Review request is invalid.", 400);
  }
  if (!body || typeof body !== "object") return failure("Review request is invalid.", 400);
  const id = typeof (body as Record<string, unknown>).id === "string"
    ? (body as Record<string, unknown>).id as string : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return failure("Review id is invalid.", 400);
  }
  const ownership = await verifyReviewOwner(context.client, context.user.id, id);
  if ("error" in ownership) return ownership.error;
  const { error } = await context.client.from("product_reviews").delete().eq("id", id);
  if (error) return failure(error.message, 500);
  revalidateTag("public-catalog");
  return NextResponse.json({ deleted: true });
}
