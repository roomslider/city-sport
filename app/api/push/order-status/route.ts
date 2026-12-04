import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { sendWebPushNotifications } from "@/lib/web-push";

export const runtime = "nodejs";

type NotifyableStatus = "confirmed" | "preparing" | "ready" | "out_for_delivery" | "delivered" | "cancelled";
function isNotifyableStatus(value: unknown): value is NotifyableStatus {
  return value === "confirmed" || value === "preparing" || value === "ready"
    || value === "out_for_delivery" || value === "delivered" || value === "cancelled";
}

export async function POST(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!tokenMatch) return NextResponse.json({ error: "Sign in as a shop team member." }, { status: 401 });
  if (!url || !anonKey || !serviceRoleKey) {
    return NextResponse.json({ error: "Push notification storage is not configured." }, { status: 500 });
  }
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Order status notification is invalid." }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "Order status notification is invalid." }, { status: 400 });
  }
  const body = payload as { saleId?: unknown; status?: unknown };
  if (typeof body.saleId !== "string" || !isNotifyableStatus(body.status)) {
    return NextResponse.json({ error: "Order and valid status are required." }, { status: 400 });
  }
  const status = body.status;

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
    .select("id,shop_id,source,status,fulfillment_status,delivery_type,customer_user_id")
    .eq("id", body.saleId).maybeSingle();
  if (saleError) return NextResponse.json({ error: saleError.message }, { status: 500 });
  if (!sale || sale.source !== "online" || sale.fulfillment_status !== status
    || (status === "cancelled" ? sale.status !== "cancelled" : sale.status === "cancelled")) {
    return NextResponse.json({ error: "Order is not in the requested status." }, { status: 409 });
  }
  const { data: membership, error: membershipError } = await userClient.from("memberships").select("shop_id")
    .eq("shop_id", sale.shop_id).eq("user_id", user.id).maybeSingle();
  if (membershipError) return NextResponse.json({ error: membershipError.message }, { status: 500 });
  if (!membership) return NextResponse.json({ error: "Shop membership is required to notify customers." }, { status: 403 });

  const eventType = `order_${status}`;
  const { error: eventError } = await admin.from("web_push_events")
    .insert({ sale_id: sale.id, event_type: eventType });
  if (eventError?.code === "23505") {
    return NextResponse.json({ notified: false, inAppNotified: Boolean(sale.customer_user_id), duplicate: true });
  }
  if (eventError) return NextResponse.json({ error: eventError.message }, { status: 500 });

  const { data: rows, error: subscriptionsError } = await admin.from("web_push_order_subscriptions")
    .select("subscription:web_push_subscriptions(id,endpoint,p256dh,auth)")
    .eq("sale_id", sale.id);
  if (subscriptionsError) return NextResponse.json({ error: subscriptionsError.message }, { status: 500 });
  const subscriptions = (rows || []).flatMap((row) => {
    const subscription = Array.isArray(row.subscription) ? row.subscription[0] : row.subscription;
    return subscription ? [subscription] : [];
  });
  const result = await sendWebPushNotifications(admin, subscriptions, {
    title: status === "cancelled" ? "Order cancelled" : `Order ${status.replaceAll("_", " ")}`,
    body: status === "confirmed"
      ? "City Sports confirmed your order."
      : status === "preparing"
        ? "City Sports is preparing your order."
        : status === "ready"
          ? sale.delivery_type === "pickup" ? "Your order is ready to collect at the store." : "Your order is ready for dispatch."
          : status === "out_for_delivery"
            ? "Your City Sports order is out for delivery."
            : status === "delivered"
              ? sale.delivery_type === "pickup" ? "Your order has been collected. Thank you!" : "Your City Sports order has been delivered."
              : "City Sports could not fulfill your order. Please contact the shop.",
    url: "/cart",
    tag: `order-${sale.id}-${status}`,
  });
  return NextResponse.json({
    notified: result.sent > 0,
    configured: result.configured,
    inAppNotified: Boolean(sale.customer_user_id),
  });
}
