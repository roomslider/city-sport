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
  const body = await request.json() as { shopId?: string; section?: "sports" | "nutrition"; category?: string; ids?: string[] };
  if (!body.shopId || !body.section || !Array.isArray(body.ids)) {
    return NextResponse.json({ error: "Shop, section and ordered product ids are required." }, { status: 400 });
  }
  const { data: membership, error: membershipError } = await client
    .from("memberships").select("role").eq("shop_id", body.shopId).eq("user_id", user.id).eq("role", "owner").maybeSingle();
  if (membershipError || !membership) return NextResponse.json({ error: "Only the shop owner can reorder products." }, { status: 403 });
  for (let index = 0; index < body.ids.length; index += 1) {
    const { error } = await client.from("products").update({ sort_order: index * 10 })
      .eq("id", body.ids[index]).eq("shop_id", body.shopId).eq("section", body.section);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }
  revalidateTag("public-catalog");
  return NextResponse.json({ saved: true });
}
