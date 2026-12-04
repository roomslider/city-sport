import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { sendWebPushNotifications } from "@/lib/web-push";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!tokenMatch) return NextResponse.json({ error: "Sign in as a shop team member." }, { status: 401 });
  if (!url || !anonKey || !serviceRoleKey) {
    return NextResponse.json({ error: "Notification storage is not configured." }, { status: 500 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Notification request is invalid." }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "Notification request is invalid." }, { status: 400 });
  }
  const body = payload as { saleId?: unknown; message?: unknown };
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (typeof body.saleId !== "string" || !message || message.length > 300) {
    return NextResponse.json({ error: "Choose an order and enter a message of up to 300 characters." }, { status: 400 });
  }

  const userClient = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: authorization } },
  });
  const { data: { user }, error: authError } = await userClient.auth.getUser(tokenMatch[1]);
  if (authError || !user) return NextResponse.json({ error: "Your session has expired." }, { status: 401 });

  const admin = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const { data: sale, error: saleError } = await admin.from("sales")
    .select("id,shop_id,source,customer_user_id")
    .eq("id", body.saleId).maybeSingle();
  if (saleError) return NextResponse.json({ error: saleError.message }, { status: 500 });
  if (!sale || sale.source !== "online") return NextResponse.json({ error: "Online order was not found." }, { status: 404 });

  const { data: membership, error: membershipError } = await userClient.from("memberships")
    .select("shop_id").eq("shop_id", sale.shop_id).eq("user_id", user.id).maybeSingle();
  if (membershipError) return NextResponse.json({ error: membershipError.message }, { status: 500 });
  if (!membership) return NextResponse.json({ error: "Shop membership is required to message customers." }, { status: 403 });

  let inAppNotified = false;
  if (sale.customer_user_id) {
    const { error: insertError } = await admin.from("app_notifications").insert({
      recipient_user_id: sale.customer_user_id,
      shop_id: sale.shop_id,
      sale_id: sale.id,
      audience: "customer",
      notification_type: "admin_message",
      title: "Message from City Sports",
      body: message,
      target_url: "/cart#order-history-title",
    });
    if (insertError) return NextResponse.json({ error: insertError.message }, { status: 500 });
    inAppNotified = true;
  }

  const { data: rows, error: subscriptionsError } = await admin.from("web_push_order_subscriptions")
    .select("subscription:web_push_subscriptions(id,endpoint,p256dh,auth)")
    .eq("sale_id", sale.id);
  if (subscriptionsError) return NextResponse.json({ error: subscriptionsError.message }, { status: 500 });
  const subscriptions = (rows || []).flatMap((row) => {
    const subscription = Array.isArray(row.subscription) ? row.subscription[0] : row.subscription;
    return subscription ? [subscription] : [];
  });
  const result = await sendWebPushNotifications(admin, subscriptions, {
    title: "Message from City Sports",
    body: message,
    url: "/cart",
    tag: `order-message-${sale.id}-${Date.now()}`,
  });
  if (!inAppNotified && result.sent === 0) {
    return NextResponse.json({ error: "This order has no signed-in customer account or active push subscription." }, { status: 409 });
  }
  return NextResponse.json({
    inAppNotified,
    notified: result.sent > 0,
    configured: result.configured,
  });
}
