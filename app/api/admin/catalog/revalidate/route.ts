import { revalidateTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

function failure(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!tokenMatch) return failure("Sign in to refresh the public catalog.", 401);
  if (!url || !key) return failure("Supabase is not configured.", 500);
  const client = createClient<any>(url, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: authorization } },
  });
  const { data: { user }, error: authError } = await client.auth.getUser(tokenMatch[1]);
  if (authError || !user) return failure("Your session has expired. Sign in again.", 401);
  let payload: unknown;
  try { payload = await request.json(); } catch { return failure("Shop details are invalid.", 400); }
  const shopId = payload && typeof payload === "object" && "shopId" in payload && typeof payload.shopId === "string"
    ? payload.shopId : "";
  if (!shopId) return failure("Shop id is required.", 400);
  const { data: membership, error } = await client.from("memberships").select("role")
    .eq("shop_id", shopId).eq("user_id", user.id).in("role", ["owner", "staff"]).maybeSingle();
  if (error || !membership) return failure("Only shop admins can refresh the catalog.", 403);
  revalidateTag("public-catalog");
  return NextResponse.json({ refreshed: true });
}
