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
  const remainingPath = url.pathname.slice(pathStart).split("/");
  if (remainingPath[0] && /(?:^|,)(?:f_|q_|w_|h_|c_|dpr_|e_)/.test(remainingPath[0])) remainingPath.shift();
  url.pathname = `${url.pathname.slice(0, pathStart)}f_auto,q_auto,w_${optimizedWidth},c_limit/${remainingPath.join("/")}`;
  return url.toString();
}

export function optimizedProductImageSrcSet(value: string | null | undefined, widths: number[]): string {
  if (!value || !isCloudinaryImageUrl(value)) return "";
  return [...new Set(widths)]
    .sort((a, b) => a - b)
    .map((width) => `${optimizedProductImageUrl(value, width)} ${width}w`)
    .join(", ");
}
