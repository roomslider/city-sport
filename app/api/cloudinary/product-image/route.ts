import { randomUUID } from "node:crypto";
import { revalidateTag } from "next/cache";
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
  if (!tokenMatch) return failure("Sign in as the shop owner to upload product images.", 401);

  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!cloudName || !apiKey || !apiSecret || !supabaseUrl || !supabaseKey) {
    return failure("Cloudinary is not configured. Add its credentials to .env.local and restart the app.", 500);
  }
  if (!/^[a-zA-Z0-9-]+$/.test(cloudName)) return failure("Cloudinary cloud name is invalid.", 500);

  const form = await request.formData();
  const files = form.getAll("files");
  if (!files.length) {
    const legacyFile = form.get("file");
    if (legacyFile) files.push(legacyFile);
  }
  const shopId = form.get("shopId");
  const productId = form.get("productId");
  const variantId = form.get("variantId");
  const shareColorPhoto = form.get("shareColorPhoto") === "true";
  const replaceIndexValue = form.get("replaceIndex");
  const replaceIndex = replaceIndexValue === null ? null : Number(replaceIndexValue);
  if (!files.length || files.length > 8 || files.some((file) => !(file instanceof File)) || typeof shopId !== "string" || typeof productId !== "string") {
    return failure("Choose 1 to 8 product photos, and provide a shop and product.", 400);
  }
  if (replaceIndex !== null && (!Number.isSafeInteger(replaceIndex) || replaceIndex < 0 || files.length !== 1)) {
    return failure("Replace one existing photo at a time.", 400);
  }
  const images = files as File[];
  if (images.some((image) => !allowedTypes.has(image.type) || image.size > maxImageSize || image.size === 0)) {
    return failure("Each photo must be a JPG, PNG, or WebP image smaller than 5 MB.", 400);
  }

  const userClient = createClient(supabaseUrl, supabaseKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: authorization } },
  });
  const { data: { user }, error: authError } = await userClient.auth.getUser(tokenMatch[1]);
  if (authError || !user) return failure("Your session has expired. Sign in again and retry.", 401);

  const { data: membership, error: membershipError } = await userClient
    .from("memberships")
    .select("shop_id")
    .eq("shop_id", shopId)
    .eq("user_id", user.id)
    .eq("role", "owner")
    .maybeSingle();
  if (membershipError || !membership) return failure("Only this shop's owner can upload product images.", 403);

  const { data: product, error: productError } = await userClient
    .from("products").select("id,image_path,image_gallery").eq("id", productId).eq("shop_id", shopId).maybeSingle();
  if (productError || !product) return failure("Product was not found in this shop.", 404);
  let existingGallery: string[] = [];
  let variantColor = "";
  if (typeof variantId === "string" && variantId) {
    const { data: variant, error: variantError } = await userClient.from("product_variants")
      .select("id,product_id,image_path,image_gallery,color")
      .eq("id", variantId).eq("product_id", productId).eq("shop_id", shopId).maybeSingle();
    if (variantError || !variant) return failure("Product variant was not found in this shop.", 404);
    variantColor = variant.color || "";
    existingGallery = Array.isArray(variant.image_gallery)
      ? variant.image_gallery.filter((url): url is string => typeof url === "string" && url.startsWith("https://res.cloudinary.com/"))
      : [];
    if (!existingGallery.length && typeof variant.image_path === "string" && variant.image_path.startsWith("https://res.cloudinary.com/")) {
      existingGallery.push(variant.image_path);
    }
  } else {
    existingGallery = Array.isArray(product.image_gallery)
      ? product.image_gallery.filter((url): url is string => typeof url === "string" && url.startsWith("https://res.cloudinary.com/"))
      : [];
    if (!existingGallery.length && typeof product.image_path === "string" && product.image_path.startsWith("https://res.cloudinary.com/")) {
      existingGallery.push(product.image_path);
    }
  }
  if (replaceIndex !== null && replaceIndex >= existingGallery.length) {
    return failure("The photo selected for replacement is no longer in this gallery.", 409);
  }
  if (replaceIndex === null && existingGallery.length + images.length > 8) {
    return failure("A product can have up to 8 photos. Remove photos before adding more.", 400);
  }

  cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });
  const folder = `sportshub/${shopId}/products`;
  const uploadedImages: string[] = [];
  for (const image of images) {
    const publicId = `product-${variantId || productId}-${randomUUID()}`;
    const imageBuffer = Buffer.from(await image.arrayBuffer());
    try {
      const uploadResult = await new Promise<{ public_id: string; secure_url: string }>((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
          { folder, public_id: publicId, resource_type: "image", overwrite: false },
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
      uploadedImages.push(cloudinary.url(uploadResult.public_id, {
        secure: true, fetch_format: "auto", quality: "auto", width: 1200, crop: "limit",
      }));
    } catch (error) {
      return failure(`Cloudinary upload failed: ${error instanceof Error ? error.message : String(error)}`, 502);
    }
  }
  const imageGallery = [...existingGallery];
  if (replaceIndex === null) imageGallery.push(...uploadedImages);
  else imageGallery[replaceIndex] = uploadedImages[0];

  const saveResult = typeof variantId === "string" && variantId
    ? shareColorPhoto
      ? await userClient.from("product_variants")
        .update({ image_path: imageGallery[0] || null, image_gallery: imageGallery })
        .eq("product_id", productId).eq("shop_id", shopId).eq("color", variantColor)
      : await userClient.from("product_variants")
        .update({ image_path: imageGallery[0] || null, image_gallery: imageGallery })
        .eq("id", variantId).eq("product_id", productId).eq("shop_id", shopId)
    : await userClient.from("products")
      .update({ image_path: imageGallery[0] || null, image_gallery: imageGallery })
      .eq("id", productId).eq("shop_id", shopId);
  const { error: saveError } = saveResult;
  if (saveError) return failure(`Image uploaded, but could not save it to the product: ${saveError.message}`, 500);

  revalidateTag("public-catalog");
  return NextResponse.json({ imageUrls: uploadedImages, imageGallery });
}
