import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  const shopId = new URL(request.url).searchParams.get("shopId");
  if (!tokenMatch || !shopId) return NextResponse.json({ error: "Sign in as the shop owner." }, { status: 401 });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.json({ error: "Supabase is not configured." }, { status: 500 });

  const client = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: authorization } },
  });
  const { data: { user }, error: authError } = await client.auth.getUser(tokenMatch[1]);
  if (authError || !user) return NextResponse.json({ error: "Your session has expired." }, { status: 401 });

  const { data: membership, error: membershipError } = await client.from("memberships")
    .select("role").eq("shop_id", shopId).eq("user_id", user.id).eq("role", "owner").maybeSingle();
  if (membershipError) return NextResponse.json({ error: "Owner access could not be verified." }, { status: 500 });
  if (!membership) return NextResponse.json({ error: "Only the shop owner can edit the catalog." }, { status: 403 });
  return NextResponse.json({ owner: true });
}
