import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { parseBrowserPushSubscription } from "@/lib/web-push";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) return NextResponse.json({ error: "Sign in as the shop owner." }, { status: 401 });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anonKey || !serviceRoleKey) {
    return NextResponse.json({ error: "Push notification storage is not configured." }, { status: 500 });
  }
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Push subscription is invalid." }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "Push subscription is invalid." }, { status: 400 });
  }
  const body = payload as { shopId?: unknown; subscription?: unknown };
  const subscription = parseBrowserPushSubscription(body.subscription);
  if (typeof body.shopId !== "string" || !subscription) {
    return NextResponse.json({ error: "Shop and valid push subscription are required." }, { status: 400 });
  }

  const userClient = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: authorization } },
  });
  const { data: { user }, error: authError } = await userClient.auth.getUser(tokenMatch[1]);
  if (authError || !user) return NextResponse.json({ error: "Your session has expired." }, { status: 401 });
  const { data: owner, error: ownerError } = await userClient.from("memberships").select("shop_id")
    .eq("shop_id", body.shopId).eq("user_id", user.id).eq("role", "owner").maybeSingle();
  if (ownerError) return NextResponse.json({ error: ownerError.message }, { status: 500 });
  if (!owner) return NextResponse.json({ saved: false, audience: "customer" });

  const admin = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const { error: saveError } = await admin.from("web_push_subscriptions").upsert({
    shop_id: body.shopId,
    audience: "owner",
    user_id: user.id,
    endpoint: subscription.endpoint,
    p256dh: subscription.keys.p256dh,
    auth: subscription.keys.auth,
  }, { onConflict: "shop_id,audience,endpoint" });
  if (saveError) return NextResponse.json({ error: saveError.message }, { status: 500 });
  return NextResponse.json({ saved: true, audience: "owner" });
}
