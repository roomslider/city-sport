import { randomUUID } from "node:crypto";
import { v2 as cloudinary } from "cloudinary";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const maxImageSize = 5 * 1024 * 1024;

function failure(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) return failure("Sign in as the shop owner to upload home images.", 401);

  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!cloudName || !apiKey || !apiSecret || !supabaseUrl || !supabaseKey) {
    return failure("Cloudinary is not configured.", 500);
  }
  if (!/^[a-zA-Z0-9-]+$/.test(cloudName)) return failure("Cloudinary cloud name is invalid.", 500);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return failure("Image upload form is invalid.", 400);
  }
  const shopId = form.get("shopId");
  const file = form.get("file");
  if (typeof shopId !== "string" || !(file instanceof File) || !allowedTypes.has(file.type)
    || file.size === 0 || file.size > maxImageSize) {
    return failure("Choose a JPG, PNG, or WebP image smaller than 5 MB.", 400);
  }

  const userClient = createClient(supabaseUrl, supabaseKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: authorization } },
  });
  const { data: { user }, error: authError } = await userClient.auth.getUser(tokenMatch[1]);
  if (authError || !user) return failure("Your session has expired. Sign in again and retry.", 401);
  const { data: membership, error: membershipError } = await userClient.from("memberships")
    .select("shop_id").eq("shop_id", shopId).eq("user_id", user.id).eq("role", "owner").maybeSingle();
  if (membershipError || !membership) return failure("Only this shop's owner can upload home images.", 403);

  cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });
  const imageBuffer = Buffer.from(await file.arrayBuffer());
  try {
    const uploadResult = await new Promise<{ public_id: string; secure_url: string }>((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        { folder: `sportshub/${shopId}/home`, public_id: `hero-${randomUUID()}`, resource_type: "image", overwrite: false },
        (error, result) => {
          if (error) { reject(error); return; }
          if (!result) { reject(new Error("Cloudinary returned no upload result.")); return; }
          resolve({ public_id: result.public_id, secure_url: result.secure_url });
        },
      );
      uploadStream.end(imageBuffer);
    });
    if (!uploadResult.secure_url.startsWith("https://res.cloudinary.com/")) {
      return failure("Cloudinary did not return a valid secure image URL.", 502);
    }
    return NextResponse.json({
      imageUrl: cloudinary.url(uploadResult.public_id, {
        secure: true, fetch_format: "auto", quality: "auto", width: 1600, crop: "limit",
      }),
    });
  } catch (error) {
    console.error("Home image upload failed.", error);
    return failure("Cloudinary could not upload this image. Retry this image.", 502);
  }
}
