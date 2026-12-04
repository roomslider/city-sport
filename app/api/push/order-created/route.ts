import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { parseBrowserPushSubscription, sendWebPushNotifications } from "@/lib/web-push";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) return NextResponse.json({ error: "Push notification storage is not configured." }, { status: 500 });
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Order notification request is invalid." }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "Order notification request is invalid." }, { status: 400 });
  }
  const body = payload as { saleId?: unknown; slug?: unknown; subscription?: unknown };
  if (typeof body.saleId !== "string" || typeof body.slug !== "string") {
    return NextResponse.json({ error: "Order and store are required." }, { status: 400 });
  }

  const admin = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const { data: sale, error: saleError } = await admin.from("sales")
    .select("id,shop_id,source,status,sale_date,customer_name")
    .eq("id", body.saleId).maybeSingle();
  if (saleError) return NextResponse.json({ error: saleError.message }, { status: 500 });
  if (!sale || sale.source !== "online" || sale.status !== "pending"
    || Date.now() - Date.parse(sale.sale_date) > 15 * 60 * 1000) {
    return NextResponse.json({ error: "Order is unavailable for notification." }, { status: 404 });
  }
  const { data: shop, error: shopError } = await admin.from("shops").select("slug")
    .eq("id", sale.shop_id).maybeSingle();
  if (shopError) return NextResponse.json({ error: shopError.message }, { status: 500 });
  if (!shop || shop.slug !== body.slug) return NextResponse.json({ error: "Store does not match the order." }, { status: 404 });

  const subscription = parseBrowserPushSubscription(body.subscription);
  if (subscription) {
    const { data: saved, error: saveError } = await admin.from("web_push_subscriptions").upsert({
      shop_id: sale.shop_id,
      audience: "customer",
      user_id: null,
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
    }, { onConflict: "shop_id,audience,endpoint" }).select("id").single();
    if (saveError) return NextResponse.json({ error: saveError.message }, { status: 500 });
    const { error: linkError } = await admin.from("web_push_order_subscriptions")
      .upsert({ sale_id: sale.id, subscription_id: saved.id }, { onConflict: "sale_id,subscription_id", ignoreDuplicates: true });
    if (linkError) return NextResponse.json({ error: linkError.message }, { status: 500 });
  }

  const { error: eventError } = await admin.from("web_push_events")
    .insert({ sale_id: sale.id, event_type: "new_order" });
  if (eventError?.code === "23505") return NextResponse.json({ notified: false, duplicate: true });
  if (eventError) return NextResponse.json({ error: eventError.message }, { status: 500 });

  const { data: subscriptions, error: subscriptionsError } = await admin.from("web_push_subscriptions")
    .select("id,endpoint,p256dh,auth").eq("shop_id", sale.shop_id).eq("audience", "owner");
  if (subscriptionsError) return NextResponse.json({ error: subscriptionsError.message }, { status: 500 });
  const result = await sendWebPushNotifications(admin, subscriptions || [], {
    title: "New City Sports order",
    body: `${sale.customer_name || "A customer"} placed an online order.`,
    url: "/admin?inbox=orders",
    tag: `order-${sale.id}`,
  });
  return NextResponse.json({ notified: result.sent > 0, configured: result.configured });
}
