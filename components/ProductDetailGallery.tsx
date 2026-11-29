"use client";

import { useState } from "react";
import { isCloudinaryImageUrl, optimizedProductImageSrcSet, optimizedProductImageUrl } from "@/lib/product-image";
import type { Product } from "@/lib/marketplace";

function colorImages(product: Product, variants: Product[]) {
  const sameColor = variants.filter((variant) => variant.color.trim().toLowerCase() === product.color.trim().toLowerCase());
  const variantImages = sameColor.flatMap((variant) => [
    ...(variant.image_gallery || []),
    variant.image_path || "",
  ]).filter(isCloudinaryImageUrl);
  const images = variantImages.length ? variantImages : [
    ...(product.product_image_gallery || []),
    product.product_image_path || "",
    ...(product.image_gallery || []),
    product.image_path || "",
  ].filter(isCloudinaryImageUrl);
  return [...new Set(images)];
}

export default function ProductDetailGallery({ product, variants }: { product: Product; variants: Product[] }) {
  const images = colorImages(product, variants);
  const [selected, setSelected] = useState(0);
  const [loadedImage, setLoadedImage] = useState("");
  const [zoomed, setZoomed] = useState(false);
  const [touchStart, setTouchStart] = useState<number | null>(null);
  const image = images[Math.min(selected, Math.max(images.length - 1, 0))];
  const loaded = image === loadedImage;

  const move = (delta: number) => {
    if (images.length < 2) return;
    setSelected((current) => (current + delta + images.length) % images.length);
  };
  const endSwipe = (touchEnd: number) => {
    if (touchStart === null) return;
    const distance = touchEnd - touchStart;
    if (Math.abs(distance) > 48) move(distance > 0 ? -1 : 1);
    setTouchStart(null);
  };

  if (!image) return <div className="cs-detail-gallery">
    <div className="cs-detail-image cs-detail-image-fallback" aria-label="No product photo available"><span>🏆</span><b>CITY <em>SPORTS</em></b></div>
  </div>;
  return <div className="cs-detail-gallery">
    <div
      className="cs-detail-image"
      onTouchStart={(event) => setTouchStart(event.touches[0]?.clientX ?? null)}
      onTouchEnd={(event) => endSwipe(event.changedTouches[0]?.clientX ?? 0)}
    >
      {!loaded && <div className="cs-product-image-placeholder" aria-hidden="true"><span>🏆</span><b>CITY <em>SPORTS</em></b></div>}
      <button className="cs-zoom-button" type="button" onClick={() => setZoomed(true)} aria-label="Zoom product photo">
        <img src={optimizedProductImageUrl(image, 1200)} srcSet={optimizedProductImageSrcSet(image, [640, 960, 1200, 1800])} sizes="(max-width: 700px) 100vw, 55vw" alt={product.name} loading="eager" fetchPriority="high" decoding="async" width="1200" height="1200" style={{ opacity: loaded ? 1 : 0 }} onLoad={() => setLoadedImage(image)} />
      </button>
      {images.length > 1 && <>
        <button className="cs-gallery-arrow previous" type="button" aria-label="Previous photo" onClick={() => move(-1)}>‹</button>
        <button className="cs-gallery-arrow next" type="button" aria-label="Next photo" onClick={() => move(1)}>›</button>
      </>}
    </div>
    {images.length > 1 && <div className="cs-detail-thumbnails" aria-label={`${product.name} photos`}>
      {images.slice(0, 8).map((photo, index) => <button key={photo} type="button" className={index === selected ? "active" : ""} aria-label={`Show photo ${index + 1} of ${product.name}`} aria-pressed={index === selected} onClick={() => setSelected(index)}>
        <img src={optimizedProductImageUrl(photo, 160)} alt="" loading="lazy" decoding="async" width="58" height="58" />
      </button>)}
    </div>}
    {zoomed && <div className="cs-image-zoom" role="dialog" aria-modal="true" aria-label={`${product.name} photo zoom`} onClick={() => setZoomed(false)}>
      <button type="button" aria-label="Close zoom" onClick={() => setZoomed(false)}>×</button>
      <img src={optimizedProductImageUrl(image, 1800)} alt={product.name} onClick={(event) => event.stopPropagation()} />
    </div>}
  </div>;
}
