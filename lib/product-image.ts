export function isCloudinaryImageUrl(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "res.cloudinary.com";
  } catch {
    return false;
  }
}

export function optimizedProductImageUrl(value: string | null | undefined, width: number): string {
  if (!value || !isCloudinaryImageUrl(value)) return value || "";

  const url = new URL(value);
  const uploadPath = "/image/upload/";
  const uploadIndex = url.pathname.indexOf(uploadPath);
  if (uploadIndex < 0) return value;

  const pathStart = uploadIndex + uploadPath.length;
  const optimizedWidth = Math.max(1, Math.round(width));
  url.pathname = `${url.pathname.slice(0, pathStart)}f_auto,q_auto,w_${optimizedWidth}/${url.pathname.slice(pathStart)}`;
  return url.toString();
}
