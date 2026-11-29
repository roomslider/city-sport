"use client";

import { useEffect, useState } from "react";
import type { Product } from "@/lib/marketplace";
import { supabase } from "@/lib/supabase";

export default function AdminProductControls({
  product, shopId, onPatch, onDelete,
}: {
  product: Product;
  shopId: string;
  onPatch: (product: Product, patch: Partial<Product>) => Promise<void>;
  onDelete: (product: Product) => Promise<void>;
}) {
  const [name, setName] = useState(product.name);
  const [price, setPrice] = useState(String(product.selling_price));
  const [stock, setStock] = useState(String(product.stock));
  const [progress, setProgress] = useState<number | null>(null);
  const [preview, setPreview] = useState("");
  const [shareColorPhoto, setShareColorPhoto] = useState(true);
  const [photoError, setPhotoError] = useState("");

  useEffect(() => {
    setName(product.name);
    setPrice(String(product.selling_price));
    setStock(String(product.stock));
  }, [product.id, product.name, product.selling_price, product.stock]);

  async function compress(file: File): Promise<File> {
    const bitmap = await createImageBitmap(file);
    try {
      const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Photo compression is not supported.");
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Photo could not be prepared.")), "image/webp", 0.82);
      });
      return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".webp", { type: "image/webp" });
    } finally {
      bitmap.close();
    }
  }

  async function upload(file: File) {
    setPhotoError("");
    if (!supabase) throw new Error("Supabase configuration is missing.");
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error || !session) throw new Error("Sign in again before uploading.");
    const compressed = await compress(file);
    const localPreview = URL.createObjectURL(compressed);
    setPreview(localPreview);
    const form = new FormData();
    form.append("files", compressed);
    form.set("shopId", shopId);
    form.set("productId", product.product_id || product.id);
    form.set("variantId", product.id);
    form.set("shareColorPhoto", String(shareColorPhoto));
    setProgress(0);
    try {
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", "/api/cloudinary/product-image");
        xhr.setRequestHeader("Authorization", `Bearer ${session.access_token}`);
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) setProgress(Math.round((event.loaded / event.total) * 100));
        };
        xhr.onerror = () => reject(new Error("Photo upload failed."));
        xhr.onload = () => {
          let result: { error?: string; imageGallery?: string[] } = {};
          try { result = JSON.parse(xhr.responseText); } catch {}
          if (xhr.status < 200 || xhr.status >= 300) {
            reject(new Error(result.error || "Photo upload failed."));
            return;
          }
          const gallery = result.imageGallery || [];
          setPreview(gallery[0] || "");
          void onPatch(product, { image_path: gallery[0] || null, image_gallery: gallery })
            .then(resolve, reject);
        };
        xhr.send(form);
      });
      setProgress(100);
      window.setTimeout(() => setProgress(null), 800);
    } catch (error) {
      setProgress(null);
      setPhotoError(error instanceof Error ? error.message : "Photo upload failed.");
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(localPreview), 5000);
    }
  }

  return <div className="cs-edit-controls" onClick={(event) => event.stopPropagation()}>
    <label>Name<input value={name} onChange={(event) => setName(event.target.value)} /></label>
    <label>Price<input type="number" min="0" step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} /></label>
    <label>Stock<input type="number" min="0" step="1" value={stock} onChange={(event) => setStock(event.target.value)} /></label>
    <div className="cs-edit-actions">
      <button type="button" onClick={() => void onPatch(product, { name: name.trim(), selling_price: Number(price), stock: Number(stock) })}>Save</button>
      <button type="button" onClick={() => void onPatch(product, { active: !product.active })}>{product.active ? "Hide" : "Show"}</button>
      <button type="button" className="danger" onClick={() => { if (confirm(`Archive ${product.name} from the public catalog? Its inventory and bill history will be kept.`)) void onDelete(product); }}>Archive</button>
    </div>
    <div className="cs-photo-actions">
      <label>Camera<input type="file" accept="image/*" capture="environment" onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) void upload(file);
        event.target.value = "";
      }} /></label>
      <label>Gallery<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) void upload(file);
        event.target.value = "";
      }} /></label>
    </div>
    <label className="cs-share-color-photo"><input type="checkbox" checked={shareColorPhoto} onChange={(event) => setShareColorPhoto(event.target.checked)} /> Use this photo for all sizes of {product.color || "this colour"}</label>
    {preview && <img className="cs-admin-photo-preview" src={preview} alt="Selected product photo preview" />}
    {photoError && <p className="cs-error" role="alert">{photoError}</p>}
    {progress !== null && <progress className="cs-admin-upload-progress" value={progress} max="100" aria-label="Photo upload progress" />}
  </div>;
}
