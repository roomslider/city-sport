"use client";

import { useEffect, useMemo, useState } from "react";
import type { Product } from "@/lib/marketplace";
import { isCloudinaryImageUrl } from "@/lib/product-image";
import { supabase } from "@/lib/supabase";

type ProductDraft = {
  name: string;
  brand: string;
  category: string;
  description: string;
  section: "sports" | "nutrition";
  variant: string;
  size: string;
  color: string;
  sku: string;
  purchasePrice: string;
  price: string;
  mrp: string;
  stock: string;
  lowStockAt: string;
  sortOrder: string;
  featured: boolean;
  active: boolean;
};

type UploadTask = {
  id: string;
  file: File;
  replaceIndex?: number;
  status: "uploading" | "done" | "failed";
  progress: number;
  message: string;
};

function productDraft(product: Product): ProductDraft {
  return {
    name: product.name,
    brand: product.brand || "",
    category: product.category || "",
    description: product.description || "",
    section: product.section || "sports",
    variant: product.variant || "",
    size: product.size || "",
    color: product.color || "",
    sku: product.sku || "",
    purchasePrice: String(product.purchase_price ?? 0),
    price: String(product.selling_price),
    mrp: product.mrp == null ? "" : String(product.mrp),
    stock: String(product.stock),
    lowStockAt: String(product.low_stock_at ?? 5),
    sortOrder: String(product.sort_order),
    featured: Boolean(product.featured),
    active: Boolean(product.active),
  };
}

export default function AdminProductControls({
  product, shopId, onPatch, onDelete,
}: {
  product: Product;
  shopId: string;
  onPatch: (product: Product, patch: Partial<Product>, persisted?: boolean, sharedColor?: boolean) => Promise<void>;
  onDelete: (product: Product) => Promise<void>;
}) {
  const [draft, setDraft] = useState(() => productDraft(product));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [shareColorPhoto, setShareColorPhoto] = useState(true);
  const [uploadTasks, setUploadTasks] = useState<UploadTask[]>([]);
  const [draggingImage, setDraggingImage] = useState<number | null>(null);
  const gallery = useMemo(() => {
    const images = [...new Set((product.image_gallery || []).filter(isCloudinaryImageUrl))];
    if (!images.length && isCloudinaryImageUrl(product.image_path)) images.push(product.image_path);
    return images;
  }, [product.image_gallery, product.image_path]);

  useEffect(() => {
    setDraft(productDraft(product));
  }, [product.id, product.name, product.brand, product.category, product.description, product.section,
    product.variant, product.size, product.color, product.sku, product.purchase_price, product.selling_price,
    product.mrp, product.stock, product.low_stock_at, product.sort_order, product.featured, product.active]);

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
        canvas.toBlob((result) => result
          ? resolve(result)
          : reject(new Error("Photo could not be prepared.")), "image/webp", 0.82);
      });
      return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".webp", { type: "image/webp" });
    } finally {
      bitmap.close();
    }
  }

  async function uploadOne(task: UploadTask) {
    const updateTask = (patch: Partial<UploadTask>) => setUploadTasks((current) =>
      current.map((item) => item.id === task.id ? { ...item, ...patch } : item));

    for (let attempt = 0; attempt < 2; attempt += 1) {
      updateTask({ status: "uploading", progress: 0, message: attempt ? "Retrying…" : "" });
      try {
        if (!supabase) throw new Error("Supabase configuration is missing.");
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (sessionError || !session) throw new Error("Sign in again before uploading.");
        const compressed = await compress(task.file);
        const form = new FormData();
        form.append("files", compressed);
        form.set("shopId", shopId);
        form.set("productId", product.product_id || product.id);
        form.set("variantId", product.id);
        form.set("shareColorPhoto", String(shareColorPhoto));
        if (task.replaceIndex !== undefined) form.set("replaceIndex", String(task.replaceIndex));
        const result = await new Promise<{ imageGallery: string[] }>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open("POST", "/api/cloudinary/product-image");
          xhr.setRequestHeader("Authorization", `Bearer ${session.access_token}`);
          xhr.upload.onprogress = (event) => {
            if (event.lengthComputable) updateTask({ progress: Math.round((event.loaded / event.total) * 100) });
          };
          xhr.onerror = () => reject(new Error("Photo upload failed. Check your connection."));
          xhr.onload = () => {
            let payload: { error?: string; imageGallery?: string[] };
            try {
              payload = JSON.parse(xhr.responseText) as { error?: string; imageGallery?: string[] };
            } catch {
              reject(new Error("The image server returned an invalid response."));
              return;
            }
            if (xhr.status < 200 || xhr.status >= 300) {
              reject(new Error(payload.error || "Photo upload failed."));
              return;
            }
            if (!Array.isArray(payload.imageGallery)) {
              reject(new Error("The image server did not return the saved gallery."));
              return;
            }
            resolve({ imageGallery: payload.imageGallery });
          };
          xhr.send(form);
        });
        await onPatch(product, {
          image_path: result.imageGallery[0] || null,
          image_gallery: result.imageGallery,
        }, true, shareColorPhoto);
        updateTask({ status: "done", progress: 100, message: "Uploaded" });
        return;
      } catch (uploadError) {
        const message = uploadError instanceof Error ? uploadError.message : "Photo upload failed.";
        if (attempt === 1) {
          updateTask({ status: "failed", message });
          return;
        }
      }
    }
  }

  async function uploadFiles(files: FileList | File[], replaceIndex?: number) {
    setError("");
    const messages: string[] = [];
    let selected = Array.from(files);
    if (!selected.length) return;
    if (replaceIndex !== undefined && selected.length !== 1) {
      setError("Replace one photo at a time.");
      return;
    }
    const invalidCount = selected.filter((file) =>
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024 || file.size === 0,
    ).length;
    selected = selected.filter((file) =>
      ["image/jpeg", "image/png", "image/webp"].includes(file.type) && file.size <= 5 * 1024 * 1024 && file.size > 0,
    );
    if (invalidCount) messages.push(`${invalidCount} invalid photo(s) skipped. Use JPG, PNG or WebP under 5 MB.`);
    if (!selected.length) return;
    if (replaceIndex === undefined && gallery.length + selected.length > 8) {
      const available = Math.max(0, 8 - gallery.length);
      const skipped = selected.length - available;
      selected = selected.slice(0, available);
      messages.push(`${skipped} photo(s) skipped because a gallery can hold at most 8. The remaining photos will upload.`);
    }
    if (messages.length) setError(messages.join(" "));
    if (!selected.length) return;
    const tasks = selected.map((file, index) => ({
      id: `${Date.now()}-${index}-${crypto.randomUUID()}`,
      file,
      ...(replaceIndex === undefined ? {} : { replaceIndex }),
      status: "uploading" as const,
      progress: 0,
      message: "",
    }));
    setUploadTasks((current) => [...current, ...tasks]);
    for (const task of tasks) await uploadOne(task);
  }

  async function saveGallery(images: string[]) {
    const next = [...new Set(images.filter(isCloudinaryImageUrl))];
    setError("");
    try {
      await onPatch(product, { image_path: next[0] || null, image_gallery: next });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Gallery changes could not be saved.");
    }
  }

  async function save() {
    setError("");
    const sellingPrice = Number(draft.price);
    const mrp = draft.mrp.trim() ? Number(draft.mrp) : null;
    const purchasePrice = Number(draft.purchasePrice);
    const stock = Number(draft.stock);
    const lowStockAt = Number(draft.lowStockAt);
    const sortOrder = Number(draft.sortOrder);
    if (!draft.name.trim() || !draft.category.trim() || !draft.price.trim()
      || !draft.purchasePrice.trim() || !draft.stock.trim() || !draft.lowStockAt.trim() || !draft.sortOrder.trim()) {
      setError("Product name, category, price, cost, stock, low-stock threshold and sort position are required.");
      return;
    }
    if (![sellingPrice, purchasePrice].every((value) => Number.isFinite(value) && value >= 0)
      || (mrp !== null && (!Number.isFinite(mrp) || mrp < sellingPrice))) {
      setError("Enter valid prices; MRP must be equal to or above the selling price.");
      return;
    }
    if (![stock, lowStockAt, sortOrder].every((value) => Number.isSafeInteger(value) && value >= 0)) {
      setError("Stock, low-stock threshold and sort position must be whole numbers.");
      return;
    }
    setSaving(true);
    try {
      await onPatch(product, {
        name: draft.name.trim(),
        brand: draft.brand.trim(),
        category: draft.category.trim(),
        description: draft.description.trim(),
        section: draft.section,
        variant: draft.variant.trim(),
        size: draft.size.trim(),
        color: draft.color.trim(),
        sku: draft.sku.trim() || null,
        purchase_price: purchasePrice,
        selling_price: sellingPrice,
        mrp,
        stock,
        low_stock_at: lowStockAt,
        sort_order: sortOrder,
        featured: draft.featured,
        active: draft.active,
      });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Product changes could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return <div className="cs-edit-controls" onClick={(event) => event.stopPropagation()}>
    <details>
      <summary>Edit product &amp; variant</summary>
      <div className="cs-edit-fields">
        <label>Name<input maxLength={120} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
        <label>Brand<input maxLength={80} value={draft.brand} onChange={(event) => setDraft({ ...draft, brand: event.target.value })} /></label>
        <label>Category<input maxLength={80} value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })} /></label>
        <label>Section<select value={draft.section} onChange={(event) => setDraft({ ...draft, section: event.target.value === "nutrition" ? "nutrition" : "sports" })}>
          <option value="sports">Sports</option><option value="nutrition">Nutrition</option>
        </select></label>
        <label>Description<textarea maxLength={2000} rows={3} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></label>
        <label>Variant label<input maxLength={80} value={draft.variant} onChange={(event) => setDraft({ ...draft, variant: event.target.value })} /></label>
        <div className="cs-edit-field-row">
          <label>Size<input maxLength={40} value={draft.size} onChange={(event) => setDraft({ ...draft, size: event.target.value })} /></label>
          <label>Colour<input maxLength={40} value={draft.color} onChange={(event) => setDraft({ ...draft, color: event.target.value })} /></label>
        </div>
        <label>SKU<input maxLength={80} value={draft.sku} onChange={(event) => setDraft({ ...draft, sku: event.target.value })} /></label>
        <div className="cs-edit-field-row">
          <label>Purchase cost<input type="number" min="0" step="0.01" value={draft.purchasePrice} onChange={(event) => setDraft({ ...draft, purchasePrice: event.target.value })} /></label>
          <label>Selling price<input type="number" min="0" step="0.01" value={draft.price} onChange={(event) => setDraft({ ...draft, price: event.target.value })} /></label>
        </div>
        <div className="cs-edit-field-row">
          <label>MRP<input type="number" min={draft.price || 0} step="0.01" value={draft.mrp} onChange={(event) => setDraft({ ...draft, mrp: event.target.value })} /></label>
          <label>Stock<input type="number" min="0" step="1" value={draft.stock} onChange={(event) => setDraft({ ...draft, stock: event.target.value })} /></label>
        </div>
        <div className="cs-edit-field-row">
          <label>Low-stock alert<input type="number" min="0" step="1" value={draft.lowStockAt} onChange={(event) => setDraft({ ...draft, lowStockAt: event.target.value })} /></label>
          <label>Sort position<input type="number" min="0" step="1" value={draft.sortOrder} onChange={(event) => setDraft({ ...draft, sortOrder: event.target.value })} /></label>
        </div>
        <label className="cs-edit-check"><input type="checkbox" checked={draft.featured} onChange={(event) => setDraft({ ...draft, featured: event.target.checked })} /> Featured</label>
        <label className="cs-edit-check"><input type="checkbox" checked={draft.active} onChange={(event) => setDraft({ ...draft, active: event.target.checked })} /> Active on public store</label>
        <div className="cs-edit-actions">
          <button type="button" disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save changes"}</button>
          <button type="button" disabled={saving} onClick={() => { setDraft(productDraft(product)); setError(""); }}>Cancel</button>
          <button type="button" className="danger" onClick={() => {
            if (confirm(`Archive ${product.name} from the public catalog? Its inventory and bill history will be kept.`)) {
              void onDelete(product).catch((deleteError: unknown) => setError(deleteError instanceof Error ? deleteError.message : "Product could not be archived."));
            }
          }}>Archive</button>
        </div>
      </div>
    </details>

    <details>
      <summary>Product photos ({gallery.length}/8)</summary>
      <div className="cs-gallery-editor">
        {gallery.map((image, index) => <div className="cs-gallery-editor-item" key={`${image}-${index}`}
          draggable
          onDragStart={() => setDraggingImage(index)}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            if (draggingImage === null || draggingImage === index) return;
            const next = [...gallery];
            const [moved] = next.splice(draggingImage, 1);
            next.splice(index, 0, moved);
            setDraggingImage(null);
            void saveGallery(next);
          }}
          onDragEnd={() => setDraggingImage(null)}
        >
          <img src={image} alt={`Product photo ${index + 1}`} loading="lazy" />
          <span>Photo {index + 1}{index === 0 ? " · Cover" : ""}</span>
          <div className="cs-gallery-editor-actions">
            <button type="button" disabled={index === 0} onClick={() => void saveGallery([image, ...gallery.filter((_, itemIndex) => itemIndex !== index)])}>Make first</button>
            <button type="button" disabled={index === 0} aria-label={`Move photo ${index + 1} up`} onClick={() => {
              const next = [...gallery];
              [next[index - 1], next[index]] = [next[index], next[index - 1]];
              void saveGallery(next);
            }}>↑</button>
            <button type="button" disabled={index === gallery.length - 1} aria-label={`Move photo ${index + 1} down`} onClick={() => {
              const next = [...gallery];
              [next[index + 1], next[index]] = [next[index], next[index + 1]];
              void saveGallery(next);
            }}>↓</button>
            <label>Replace<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
              const files = event.target.files;
              if (files?.length) void uploadFiles(files, index);
              event.target.value = "";
            }} /></label>
            <button type="button" className="danger" onClick={() => void saveGallery(gallery.filter((_, itemIndex) => itemIndex !== index))}>Delete</button>
          </div>
        </div>)}
        <label className="cs-add-gallery">
          Add photos
          <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={gallery.length >= 8} onChange={(event) => {
            const files = event.target.files;
            if (files?.length) void uploadFiles(files);
            event.target.value = "";
          }} />
        </label>
        <div className="cs-gallery-dropzone" onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
          event.preventDefault();
          if (event.dataTransfer.files.length) void uploadFiles(event.dataTransfer.files);
        }}>Drop multiple photos here</div>
        <label className="cs-share-color-photo"><input type="checkbox" checked={shareColorPhoto} onChange={(event) => setShareColorPhoto(event.target.checked)} /> Share new photos with all {product.color || "default colour"} variants</label>
        {uploadTasks.map((task) => <div className="cs-upload-task" key={task.id}>
          <span>{task.file.name}</span>
          {task.status === "uploading" && <progress value={task.progress} max="100" aria-label={`Uploading ${task.file.name}`} />}
          <small>{task.message || (task.status === "uploading" ? `${task.progress}%` : "")}</small>
          {task.status === "failed" && <button type="button" onClick={() => void uploadOne(task)}>Retry</button>}
        </div>)}
      </div>
    </details>
    {error && <p className="cs-error" role="alert">{error}</p>}
  </div>;
}
