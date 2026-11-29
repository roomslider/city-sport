import { createHmac } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function failure(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: Request) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const rateLimitSecret = process.env.REVIEW_RATE_LIMIT_SECRET;
  if (!supabaseUrl || !supabaseKey || !rateLimitSecret) {
    return failure("Review submissions are not configured.", 500);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return failure("Review details are invalid.", 400);
  }
  if (!body || typeof body !== "object") return failure("Review details are invalid.", 400);
  const payload = body as Record<string, unknown>;
  const productId = typeof payload.productId === "string" ? payload.productId : "";
  const rating = Number(payload.rating);
  const name = typeof payload.name === "string" ? payload.name.trim() : "";
  const comment = typeof payload.comment === "string" ? payload.comment.trim() : "";
  const deviceId = typeof payload.deviceId === "string" ? payload.deviceId.slice(0, 100) : "";
  const honeypot = typeof payload.website === "string" ? payload.website : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(productId)
    || !Number.isInteger(rating) || rating < 1 || rating > 5
    || name.length > 80 || comment.length > 1000 || !deviceId) {
    return failure("Enter a rating and valid review details.", 400);
  }

  const forwardedIp = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const clientIp = request.headers.get("x-real-ip") || forwardedIp || "unknown";
  const clientKeyHash = createHmac("sha256", rateLimitSecret)
    .update(`${clientIp}:${deviceId}`)
    .digest("hex");
  const client = createClient(supabaseUrl, supabaseKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const { data, error } = await client.rpc("submit_product_review", {
    p_product_id: productId,
    p_rating: rating,
    p_name: name,
    p_comment: comment,
    p_client_key_hash: clientKeyHash,
    p_honeypot: honeypot,
  });
  if (error) return failure(error.message, 400);
  const result = Array.isArray(data) ? data[0] : data;
  if (result?.rate_limited) return failure("You have sent several reviews recently. Try again later.", 429);
  return NextResponse.json({ received: true, pending: true }, { status: 201 });
}
