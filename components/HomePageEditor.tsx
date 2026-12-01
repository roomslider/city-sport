"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import type { HomeSettings } from "@/lib/marketplace";
import { optimizedProductImageUrl } from "@/lib/product-image";
import { supabase } from "@/lib/supabase";

type HeroSettings = HomeSettings["hero"];
type UploadTask = {
  id: string;
  file: File;
  progress: number;
  status: "uploading" | "done" | "error";
  error?: string;
  replaceIndex?: number;
};

async function compressImage(file: File) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size <= 2 * 1024 * 1024) {
    bitmap.close();
    return file;
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new Error("Could not prepare this image for upload.");
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.84));
  if (!blob) throw new Error("Could not compress this image.");
  return new File([blob], `${file.name.replace(/\.[^.]+$/, "")}.webp`, { type: "image/webp" });
}

export default function HomePageEditor({
  shopId,
  settings,
  onSave,
}: {
  shopId: string;
  settings: HeroSettings;
  onSave: (settings: HeroSettings) => Promise<void>;
}) {
  const [draft, setDraft] = useState(settings);
  const [tasks, setTasks] = useState<UploadTask[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  useEffect(() => setDraft(settings), [settings]);

  const updateTask = (id: string, patch: Partial<UploadTask>) => {
    setTasks((current) => current.map((task) => task.id === id ? { ...task, ...patch } : task));
  };

  const upload = async (task: UploadTask) => {
    updateTask(task.id, { status: "uploading", progress: 0, error: undefined });
    try {
      const file = await compressImage(task.file);
      if (!supabase) throw new Error("Supabase configuration is missing.");
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session) throw new Error("Sign in again and retry this image.");
      const form = new FormData();
      form.set("shopId", shopId);
      form.set("file", file);
      const imageUrl = await new Promise<string>((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open("POST", "/api/cloudinary/home-image");
        request.setRequestHeader("Authorization", `Bearer ${session.access_token}`);
        request.upload.onprogress = (event) => {
          if (event.lengthComputable) updateTask(task.id, { progress: Math.round(event.loaded / event.total * 100) });
        };
        request.onload = () => {
          let response: { imageUrl?: string; error?: string } = {};
          try { response = JSON.parse(request.responseText) as typeof response; } catch { response = {}; }
          if (request.status < 200 || request.status >= 300 || !response.imageUrl) {
            reject(new Error(response.error || "Image upload failed."));
            return;
          }
          resolve(response.imageUrl);
        };
        request.onerror = () => reject(new Error("Network error while uploading this image."));
        request.onabort = () => reject(new Error("Image upload was cancelled."));
        request.send(form);
      });
      setDraft((current) => ({
        ...current,
        images: task.replaceIndex === undefined
          ? [...current.images, imageUrl]
          : current.images.map((image, index) => index === task.replaceIndex ? imageUrl : image),
      }));
      updateTask(task.id, { status: "done", progress: 100 });
      setMessage(`${task.file.name} uploaded.`);
    } catch (uploadError) {
      const message = uploadError instanceof Error ? uploadError.message : "Image upload failed.";
      updateTask(task.id, { status: "error", error: message });
      setError(`${task.file.name}: ${message}`);
    }
  };

  const startUploads = async (files: FileList | File[], replaceIndex?: number) => {
    const selected = Array.from(files);
    if (!selected.length) return;
    if (selected.some((file) => !["image/jpeg", "image/png", "image/webp"].includes(file.type))) {
      setError("Choose JPG, PNG, or WebP images.");
      return;
    }
    if (replaceIndex !== undefined && selected.length !== 1) {
      setError("Replace one hero image at a time.");
      return;
    }
    const pendingAdds = tasks.filter((task) => task.status === "uploading" && task.replaceIndex === undefined).length;
    if (replaceIndex === undefined && draft.images.length + pendingAdds + selected.length > 8) {
      setError("A homepage hero can have up to 8 images.");
      return;
    }
    setError("");
    setMessage("");
    const nextTasks = selected.map((file, index): UploadTask => ({
      id: `${Date.now()}-${index}-${crypto.randomUUID()}`,
      file,
      progress: 0,
      status: "uploading",
      replaceIndex: replaceIndex === undefined ? undefined : replaceIndex + index,
    }));
    setTasks((current) => [...current, ...nextTasks]);
    for (const task of nextTasks) await upload(task);
  };

  const retry = (task: UploadTask) => void upload(task);
  const moveImage = (from: number, to: number) => {
    if (to < 0 || to >= draft.images.length) return;
    setDraft((current) => {
      const images = [...current.images];
      [images[from], images[to]] = [images[to], images[from]];
      return { ...current, images };
    });
  };

  const save = async () => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await onSave(draft);
      setMessage("Homepage hero saved.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Homepage settings could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  return <section className="cs-home-editor" aria-labelledby="home-editor-title">
    <div className="cs-home-editor-heading"><div><small>Owner tools</small><h2 id="home-editor-title">Edit homepage hero</h2></div></div>
    <div className="cs-home-editor-fields">
      <label>Tagline<input maxLength={100} value={draft.eyebrow} onChange={(event) => setDraft((current) => ({ ...current, eyebrow: event.target.value }))} /></label>
      <label>Heading<textarea maxLength={120} rows={2} value={draft.title} onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))} /></label>
      <label>Description<textarea maxLength={400} rows={3} value={draft.description} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} /></label>
    </div>
    <div className="cs-home-image-list">
      {draft.images.map((image, index) => <div
        className="cs-home-image-item"
        key={`${image}-${index}`}
        draggable
        onDragStart={() => setDragIndex(index)}
        onDragOver={(event) => event.preventDefault()}
        onDrop={() => { if (dragIndex !== null) moveImage(dragIndex, index); setDragIndex(null); }}
        onDragEnd={() => setDragIndex(null)}
      >
        <Image src={image} loader={({ src, width }) => optimizedProductImageUrl(src, width)} alt={`Homepage hero image ${index + 1}`} width={240} height={135} sizes="240px" />
        <span>{index === 0 ? "Cover image" : `Image ${index + 1}`}</span>
        <div className="cs-home-image-actions">
          <button type="button" disabled={index === 0} onClick={() => moveImage(index, index - 1)} aria-label={`Move image ${index + 1} up`}>↑</button>
          <button type="button" disabled={index === draft.images.length - 1} onClick={() => moveImage(index, index + 1)} aria-label={`Move image ${index + 1} down`}>↓</button>
          <label>Replace<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { if (event.target.files?.length) void startUploads(event.target.files, index); event.target.value = ""; }} /></label>
          <button type="button" className="danger" onClick={() => setDraft((current) => ({ ...current, images: current.images.filter((_, itemIndex) => itemIndex !== index) }))}>Delete</button>
        </div>
      </div>)}
      {!draft.images.length && <p className="cs-empty">No hero images yet. Add one or more images below.</p>}
    </div>
    <label className="cs-home-image-add">＋ Add hero images<input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => { if (event.target.files?.length) void startUploads(event.target.files); event.target.value = ""; }} /></label>
    {tasks.map((task) => <div className="cs-home-upload-task" key={task.id}>
      <span>{task.file.name}</span><progress max="100" value={task.progress} />
      {task.status === "error" ? <><small role="alert">{task.error}</small><button type="button" onClick={() => retry(task)}>Retry</button></>
        : <small>{task.status === "done" ? "Uploaded" : `Uploading ${task.progress}%`}</small>}
    </div>)}
    {error && <p className="cs-message cs-error" role="alert">{error}</p>}
    {message && <p className="cs-message" role="status">{message}</p>}
    <button className="cs-home-editor-save" type="button" disabled={busy || tasks.some((task) => task.status === "uploading")} onClick={() => void save()}>
      {busy ? "Saving…" : "Save homepage hero"}
    </button>
  </section>;
}
